import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import type { AdminContext } from "@/auth/admin-context";
import type { Permission } from "@/auth/permissions";
import { requirePermission } from "@/auth/require-permission";
import { validationFailed } from "@/shared/errors";

/*
 * Declares an endpoint: its documentation (generated from the same Zod
 * schemas the services validate with) and a handler that only translates
 * HTTP into one service call. Business rules, validation of business input
 * and permission checks all stay in the services; this layer adds path
 * parameter checks and the response envelope.
 */

type HandlerArgs = {
  request: FastifyRequest;
  reply: FastifyReply;
  params: Record<string, string>;
  query: unknown;
  body: unknown;
};

export type RouteDefinition = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  summary: string;
  description?: string;
  tags: string[];
  /* Path parameters that must be UUIDs. Others are passed through as strings. */
  uuidParams?: readonly string[];
  query?: z.ZodType;
  body?: z.ZodType;
  response?: z.ZodType;
  /* Success status; 204 sends no body. */
  status?: 200 | 201 | 202 | 204;
  headers?: z.ZodType;
};

export type AdminRouteDefinition = RouteDefinition & {
  /* The permission the service enforces, for documentation (null: any active administrator). */
  permission: Permission | null;
  handler(args: HandlerArgs & { ctx: AdminContext }): Promise<unknown>;
};

export type PublicRouteDefinition = RouteDefinition & {
  handler(args: HandlerArgs): Promise<unknown>;
};

/* A Zod schema as OpenAPI 3.1 (JSON Schema 2020-12), describing the input side. */
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return rest;
}

const errorSchema = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message", "requestId"],
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        details: { type: "object" },
        requestId: { type: "string" },
      },
    },
  },
};

function documentation(def: RouteDefinition, extra: Record<string, unknown>) {
  const status = def.status ?? 200;
  const params = (def.url.match(/:([A-Za-z]+)/g) ?? []).map((p) => p.slice(1));
  return {
    summary: def.summary,
    description: def.description,
    tags: def.tags,
    ...(params.length && {
      params: {
        type: "object",
        required: params,
        properties: Object.fromEntries(
          params.map((p) => [
            p,
            def.uuidParams?.includes(p) ? { type: "string", format: "uuid" } : { type: "string" },
          ]),
        ),
      },
    }),
    ...(def.query && { querystring: jsonSchema(def.query) }),
    ...(def.body && { body: jsonSchema(def.body) }),
    ...(def.headers && { headers: jsonSchema(def.headers) }),
    response: {
      [status]:
        status === 204
          ? { description: "No content", type: "null" }
          : {
              description: "Success",
              type: "object",
              required: ["data"],
              properties: { data: def.response ? jsonSchema(def.response) : {} },
            },
      "4XX": { description: "Client error", ...errorSchema },
      "5XX": { description: "Server error", ...errorSchema },
    },
    ...extra,
  };
}

function checkParams(def: RouteDefinition, raw: unknown): Record<string, string> {
  const params = (raw ?? {}) as Record<string, string>;
  for (const name of def.uuidParams ?? []) {
    if (!z.uuid().safeParse(params[name]).success) {
      throw validationFailed("Some details are missing or invalid.", {
        issues: [{ path: name, message: "Invalid identifier." }],
      });
    }
  }
  return params;
}

/*
 * Responses are serialised as-is (see app.ts), so a `response` schema is the
 * documented contract the frontends generate their types from. Outside
 * production every response is checked against it, after the same JSON
 * round trip the client sees, so the contract cannot drift from the
 * services unnoticed: tests fail instead of a frontend misreading data.
 */
const CHECK_RESPONSES = process.env.NODE_ENV !== "production";

function checkResponse(def: RouteDefinition, result: unknown) {
  if (!CHECK_RESPONSES || !def.response || def.status === 204) return;
  const wire: unknown = JSON.parse(JSON.stringify(result ?? null));
  const parsed = def.response.safeParse(wire);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`${def.method} ${def.url} response does not match its schema: ${issues}`);
  }
}

async function send(def: RouteDefinition, reply: FastifyReply, result: unknown) {
  checkResponse(def, result);
  if (def.status === 204) return reply.status(204).send();
  return reply.status(def.status ?? 200).send({ data: result });
}

export function adminRoute(app: FastifyInstance, def: AdminRouteDefinition) {
  const permissionNote = def.permission
    ? `Requires permission \`${def.permission}\`.`
    : "Requires an active administrator.";
  app.route({
    method: def.method,
    url: def.url,
    schema: documentation(
      { ...def, description: [def.description, permissionNote].filter(Boolean).join("\n\n") },
      { security: [{ clerkSession: [] }], "x-required-permission": def.permission },
    ),
    handler: async (request, reply) => {
      // Permission before any input is examined: someone without access
      // learns nothing from validation errors. Services check it again.
      if (def.permission) requirePermission(request.adminContext?.actor, def.permission);
      const result = await def.handler({
        request,
        reply,
        ctx: request.adminContext!,
        params: checkParams(def, request.params),
        query: request.query,
        body: request.body,
      });
      return send(def, reply, result);
    },
  });
}

export function publicRoute(app: FastifyInstance, def: PublicRouteDefinition) {
  app.route({
    method: def.method,
    url: def.url,
    schema: documentation(def, { security: [] }),
    handler: async (request, reply) => {
      const result = await def.handler({
        request,
        reply,
        params: checkParams(def, request.params),
        query: request.query,
        body: request.body,
      });
      return send(def, reply, result);
    },
  });
}

/* Parses a query string with a Zod schema (values arrive as strings). */
export function parseQuery<T extends z.ZodType>(schema: T, query: unknown): z.output<T> {
  const parsed = schema.safeParse(query ?? {});
  if (!parsed.success) {
    throw validationFailed("Some details are missing or invalid.", {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return parsed.data;
}

/* A query list given comma-separated (?status=a,b) or repeated (?status=a&status=b). */
export const csvList = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) =>
    value === undefined
      ? undefined
      : [value]
          .flat()
          .flatMap((v) => v.split(","))
          .filter(Boolean),
  );

import { randomUUID } from "node:crypto";

import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";

import { clerkIdentityFor } from "@/auth/clerk-identity";
import type { IdentityProvider } from "@/auth/identity";
import type { Config } from "@/config/env";
import type { DatabaseHandle } from "@/database/client";
import { registerErrorHandling } from "@/http/errors";
import { adminAuthentication, clerkTokenVerifier, type TokenVerifier } from "@/plugins/admin-auth";
import { healthRoutes } from "@/routes/health";
import { adminAcademyRoutes } from "@/routes/v1/admin-academy";
import { adminPlatformRoutes } from "@/routes/v1/admin-platform";
import { adminSupportRoutes } from "@/routes/v1/admin-support";
import { publicAcademyRoutes } from "@/routes/v1/public-academy";
import { publicSupportRoutes } from "@/routes/v1/public-support";
import { webhookRoutes } from "@/routes/v1/webhooks";
import { createPaystackClient, type PaystackClient } from "@/modules/payments/paystack";

export const API_VERSION = "1.0.0";

/* Request bodies are small JSON documents; anything larger is refused. */
const BODY_LIMIT = 32 * 1024;
/*
 * Time a client may take to send its whole request. Fastify's default is no
 * limit, so a client sending one byte at a time could hold a connection for
 * ever. It does not limit how long a reply takes (Paystack may be slow).
 */
const REQUEST_TIMEOUT_MS = 30_000;
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

export type AppDependencies = {
  config: Config;
  database: DatabaseHandle;
  /* Overrides for tests; default to Clerk when it is configured. */
  identity?: IdentityProvider | null;
  verifyToken?: TokenVerifier | null;
  /* Override for tests; defaults to Paystack when a secret key is configured. */
  paystack?: PaystackClient | null;
  logger?: FastifyServerOptions["logger"];
};

/* Pino options: no credentials, bodies, client addresses or query strings in logs. */
export function loggerOptions(config: Config): FastifyServerOptions["logger"] {
  return {
    level: config.logLevel,
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
      censor: "[redacted]",
    },
    serializers: {
      req: (req: { method: string; url: string; id: string }) => ({
        id: req.id,
        method: req.method,
        path: req.url.split("?")[0],
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
  };
}

/*
 * Builds the API. No listening, no process handlers: server.ts owns those,
 * so tests can build as many isolated instances as they need.
 */
export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { config, database } = deps;
  const app = Fastify({
    logger: deps.logger ?? loggerOptions(config),
    bodyLimit: BODY_LIMIT,
    requestTimeout: REQUEST_TIMEOUT_MS,
    http: {
      // Node's own limit for the headers is 60 s, and when that is the longer
      // of the two it is applied to the whole request instead of ours.
      headersTimeout: REQUEST_TIMEOUT_MS,
      // How often Node looks for late requests (30 s unless set).
      connectionsCheckingInterval: 5_000,
    },
    // Trust exactly the configured number of proxy hops (as a numeric setting would).
    trustProxy:
      config.trustProxyHops > 0
        ? (_address: string, hop: number) => hop < config.trustProxyHops
        : false,
    requestIdHeader: false,
    genReqId: (req) => {
      const supplied = req.headers["x-request-id"];
      return typeof supplied === "string" && REQUEST_ID.test(supplied) ? supplied : randomUUID();
    },
    routerOptions: { maxParamLength: 200 },
  });

  // The services validate every input with their own Zod schemas, which are
  // also what the route schemas below are generated from. Fastify's
  // validator and serializer are bypassed so there is one source of truth.
  app.setValidatorCompiler(() => (data) => ({ value: data }));
  app.setSerializerCompiler(() => (data) => JSON.stringify(data));

  // JSON only: other body types are refused with 415.
  app.removeContentTypeParser("text/plain");

  app.decorateRequest("adminContext", null);
  // Requests in flight at shutdown finish, then their connection closes: a
  // kept-alive one would hold the server open until the shutdown deadline.
  let closing = false;
  app.addHook("preClose", async () => {
    closing = true;
  });
  app.addHook("onSend", async (request, reply) => {
    if (closing) reply.header("connection", "close");
    reply.header("x-request-id", request.id);
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
  });

  // Each path family accepts only the browser origin that uses it.
  const corsBase = {
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["content-type", "authorization", "idempotency-key", "x-request-id"],
    exposedHeaders: ["x-request-id", "retry-after", "idempotent-replayed"],
    credentials: false,
    maxAge: 600,
  };
  await app.register(cors, {
    hook: "onRequest",
    delegator: (request, callback) => {
      const path = (request.url ?? "").split("?")[0];
      const origins = path.startsWith("/v1/public/academy/")
        ? [config.academyUrl]
        : path.startsWith("/v1/admin/")
          ? [config.adminUrl]
          : [];
      callback(null, { ...corsBase, origin: origins.length ? origins : false });
    },
  });

  registerErrorHandling(app);

  // Registered before the routes: onClose hooks run last registered first,
  // so webhook events still being processed finish while the pool is open.
  app.addHook("onClose", async () => {
    await database.close();
  });

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "Huzali API",
        version: API_VERSION,
        description:
          "Backend for Huzali Academy and the Huzali administration portal.\n\n" +
          'Successful responses are `{ "data": ... }`; failures are `{ "error": { code, message, details?, requestId } }`. ' +
          "Send `x-request-id` to correlate a request; it is echoed back.\n\n" +
          "`/v1/public/academy` is called by huzali.academy without sign-in. `/v1/admin` requires a Clerk session token " +
          "from the admin portal, an active administrator record, and the permission named on each operation. " +
          "`/v1/public/beauty` and `/v1/admin/beauty` are reserved for Huzali Beauty World.",
      },
      servers: [{ url: config.apiUrl }],
      components: {
        securitySchemes: {
          clerkSession: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
            description: "A Clerk session token for the Huzali admin portal (Clerk `getToken()`).",
          },
        },
      },
    },
  });
  if (config.apiDocs) {
    await app.register(swaggerUi, { routePrefix: "/docs", staticCSP: true });
    app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
  }

  healthRoutes(app, database);

  const paystack =
    deps.paystack !== undefined
      ? deps.paystack
      : config.paystack
        ? createPaystackClient(config.paystack)
        : null;

  await app.register(async (scope) => publicAcademyRoutes(scope, database.db, paystack), {
    prefix: "/v1/public/academy",
  });
  await app.register(async (scope) => publicSupportRoutes(scope, database.db, paystack), {
    prefix: "/v1/public/academy/support",
  });
  await app.register(async (scope) => webhookRoutes(scope, { db: database.db, paystack }), {
    prefix: "/v1/webhooks",
  });

  const identity =
    deps.identity !== undefined
      ? deps.identity
      : config.clerk
        ? clerkIdentityFor(config.clerk.secretKey, config.adminUrl)
        : null;
  const verifyToken =
    deps.verifyToken !== undefined
      ? deps.verifyToken
      : config.clerk
        ? clerkTokenVerifier({ ...config.clerk, authorizedParties: [config.adminUrl] })
        : null;
  await app.register(
    async (scope) => {
      scope.addHook("onRequest", adminAuthentication({ db: database.db, identity, verifyToken }));
      await scope.register(async (academy) => adminAcademyRoutes(academy, { paystack }), {
        prefix: "/academy",
      });
      await scope.register(async (support) => adminSupportRoutes(support, { paystack }), {
        prefix: "/support",
      });
      adminPlatformRoutes(scope, { identity });
    },
    { prefix: "/v1/admin" },
  );

  return app;
}

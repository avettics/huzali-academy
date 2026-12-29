import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type { ApplicationStatus } from "../../../lib/api/types.ts";
import type { Permission } from "../../../lib/permissions/permissions.ts";
import {
  ADMIN_ID,
  ALL_PERMISSIONS,
  contributionList,
  decisionsFor,
  enquiryList,
  id,
  intakeList,
  makeWorld,
  overview,
  PERMISSIONS,
  supportSummary,
  type World,
} from "./data.ts";

/*
 * A stand-in for the Huzali API, for browser tests and local design work:
 * synthetic records in memory, no database, no Paystack, no email.
 *
 *   npm run stub:api              http://127.0.0.1:4100
 *
 * It enforces the same permission per request as the API's contract states,
 * so a screen that asks for something its administrator may not read is
 * refused here too. It does NOT verify the session token's signature: never
 * expose it beyond this machine.
 *
 * Each signed-in session (the token's `sid`) has its own records and
 * settings, so tests running side by side don't affect each other:
 *
 *   PUT /__stub/<sid>    { permissions?, access?, applications?, faults? }   start afresh
 *   GET /__stub/<sid>    the requests that session has made
 */
type Fault = {
  method?: string;
  /* The start of the path, e.g. "/v1/admin/academy/applications". */
  path: string;
  /* Only this path, not those below it. */
  exact?: boolean;
  /* 0 drops the connection. */
  status?: number;
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
  delayMs?: number;
  /* How many matching requests it affects (default: all). */
  times?: number;
};
type Setup = {
  permissions?: Permission[];
  access?: "active" | "suspended" | "unverified";
  applications?: number;
  faults?: Fault[];
  /* Change these settings but keep the records and the request log. */
  keep?: boolean;
};
type Session = {
  permissions: Permission[];
  access: NonNullable<Setup["access"]>;
  world: World;
  faults: Fault[];
  log: { method: string; path: string; query: string; status: number; body?: unknown }[];
};
type Reply = { status?: number; data?: unknown; error?: { code: string; message: string; details?: unknown } };
type Context = {
  params: string[];
  query: URLSearchParams;
  body: Record<string, unknown>;
  session: Session;
  world: World;
};
type Route = [method: string, path: RegExp, permission: Permission | null, handle: (c: Context) => Reply];

const PORT = Number(process.env.STUB_API_PORT ?? 4100);
const sessions = new Map<string, Session>();

function newSession(setup: Setup = {}): Session {
  return {
    permissions: setup.permissions ?? ALL_PERMISSIONS,
    access: setup.access ?? "active",
    world: makeWorld(setup.applications),
    faults: setup.faults ?? [],
    log: [],
  };
}

const ok = (data: unknown): Reply => ({ data });
const none: Reply = { status: 204 };
const refuse = (status: number, code: string, message: string, details?: unknown): Reply => ({
  status,
  error: { code, message, details },
});
const notFound = refuse(404, "not_found", "Not found.");
const found = (data: unknown): Reply => (data === undefined ? notFound : ok(data));

/* Filters by status, searches, then takes the page asked for: as the API's lists do. */
function list<T extends { status: string }>(rows: T[], query: URLSearchParams, text: (row: T) => string): Reply {
  const wanted = query.get("status")?.split(",").filter(Boolean) ?? [];
  const search = query.get("search")?.toLowerCase();
  const limit = Math.min(200, Number(query.get("limit") ?? 50));
  const offset = Number(query.get("offset") ?? 0);
  return ok(
    rows
      .filter((row) => (wanted.length ? wanted.includes(row.status) : true))
      .filter((row) => (search ? text(row).toLowerCase().includes(search) : true))
      .slice(offset, offset + limit),
  );
}

const A = "/v1/admin/academy";
const route = (method: string, path: string, permission: Permission | null, handle: Route[3]): Route => [
  method,
  new RegExp(`^${path.replace(/\{\}/g, "([^/]+)")}$`),
  permission,
  handle,
];

const DECIDED: Record<string, ApplicationStatus> = {
  start_review: "under_review",
  waitlist: "waitlisted",
  accept: "accepted",
  reject: "rejected",
  withdraw: "withdrawn",
};

const ROUTES: Route[] = [
  route("GET", "/v1/admin/overview", null, ({ world, session }) =>
    ok(overview(world, (permission) => session.permissions.includes(permission))),
  ),
  route("GET", "/v1/admin/permissions", null, () =>
    ok(Object.entries(PERMISSIONS).map(([key, description]) => ({ key, namespace: key.split(".")[0], description }))),
  ),

  // Admissions
  route("GET", `${A}/applications`, "academy.applications.read", ({ world, query }) =>
    list(
      world.applications.filter((a) => !query.get("intakeId") || a.intake.id === query.get("intakeId")),
      query,
      (a) => `${a.reference} ${a.fullName}`,
    ),
  ),
  route("GET", `${A}/applications/{}`, "academy.applications.read", ({ world, params }) =>
    found(world.detail(params[0])),
  ),
  route("POST", `${A}/applications/{}/decisions`, "academy.applications.review", ({ world, params, body }) => {
    const detail = world.detail(params[0]);
    if (!detail) return notFound;
    const decision = String(body.decision);
    if (!detail.decisions.some((allowed) => allowed === decision))
      return refuse(409, "invalid_transition", "This application has changed since you opened it.");
    const status = DECIDED[decision];
    Object.assign(detail.application, { status, decidedAt: new Date().toISOString() });
    detail.decisions = decisionsFor(status);
    detail.history.push({
      id: detail.history.length + 1,
      occurredAt: new Date().toISOString(),
      actorKind: "admin",
      actorEmail: "admin1@example.test",
      action: `application.${status}`,
      data: body.reason ? { reason: body.reason } : {},
    });
    world.applications.find((a) => a.id === params[0])!.status = status;
    return ok({ id: params[0], status });
  }),
  route("GET", `${A}/applications/{}/payment-attempts`, "academy.payments.manage", ({ world, params }) =>
    ok(world.attempts.filter((a) => a.applicationId === params[0])),
  ),
  route("GET", `${A}/applications/{}/refunds`, "academy.payments.manage", ({ world }) => ok(world.refunds)),
  route("POST", `${A}/applications/{}/refunds/check`, "academy.payments.manage", ({ params }) =>
    ok({ id: params[0], payments: 1, refunds: 0, disputes: 0 }),
  ),

  // Payments
  route("GET", `${A}/payment-attempts`, "academy.payments.manage", ({ world }) => ok(world.attempts)),
  route("POST", `${A}/payment-attempts/{}/check`, "academy.payments.manage", ({ world, params }) => {
    const attempt = world.attempts.find((a) => a.id === params[0]);
    if (!attempt) return notFound;
    attempt.status = "succeeded";
    return ok({ id: attempt.id, status: attempt.status });
  }),
  route("GET", `${A}/payment-issues`, "academy.payments.manage", ({ world, query }) =>
    ok(world.issues.filter((i) => i.status === (query.get("status") ?? "open"))),
  ),
  route("POST", `${A}/payment-issues/{}/resolution`, "academy.payments.manage", ({ world, params, body }) => {
    const issue = world.issues.find((i) => i.id === params[0]);
    if (!issue) return notFound;
    Object.assign(issue, {
      status: "resolved",
      resolutionNote: body.note,
      resolutionOutcome: body.outcome,
      resolvedAt: new Date().toISOString(),
    });
    return ok({ id: issue.id, status: "resolved", outcome: body.outcome, paymentHold: "none" });
  }),
  route("POST", `${A}/payments/{}/allocations`, "academy.payments.manage", ({ world, body }) => {
    const minor = Math.round(Number(String(body.amount).replace(/,/g, "")) * 100);
    const payment = world.refunds.payments[0];
    if (minor > payment.unallocatedMinor)
      return refuse(400, "validation_failed", "Check the form.", {
        issues: [{ path: "amount", message: "This is more than the payment has unallocated." }],
      });
    payment.unallocatedMinor -= minor;
    payment.allocatedMinor += minor;
    return ok({
      allocationId: id(7, 800),
      amountMinor: minor,
      allocatedMinor: payment.allocatedMinor,
      replayed: false,
    });
  }),

  // Students
  route("GET", `${A}/enrollments`, "academy.enrollments.manage", ({ world, query }) =>
    list(world.enrollments, query, (e) => `${e.fullName} ${e.application.reference}`),
  ),
  route("POST", `${A}/enrollments`, "academy.enrollments.manage", () => ok({ id: id(8, 50) })),
  route("GET", `${A}/offerings/{}/class-options`, "academy.enrollments.manage", ({ world }) => ok(world.classOptions)),
  route("PUT", `${A}/enrollments/{}/class`, "academy.enrollments.manage", () => ok({})),
  route("POST", `${A}/enrollments/{}/status`, "academy.enrollments.manage", ({ world, params, body }) => {
    const enrollment = world.enrollments.find((e) => e.id === params[0]);
    if (!enrollment) return notFound;
    enrollment.status = body.status as typeof enrollment.status;
    return ok({});
  }),

  // Programmes, intakes and setup
  route("GET", `${A}/programmes`, "academy.programmes.manage", ({ world }) => ok(world.programmes)),
  route("POST", `${A}/programmes`, "academy.programmes.manage", ({ world, body }) => {
    if (world.programmes.some((p) => p.slug === body.slug))
      return refuse(400, "validation_failed", "Check the form.", {
        issues: [{ path: "slug", message: "Another programme uses this slug." }],
      });
    const programme = { ...world.programmes[0], ...body, id: id(3, 90), modules: [] };
    world.programmes.push(programme);
    return { status: 201, data: programme };
  }),
  route("GET", `${A}/programmes/{}`, "academy.programmes.manage", ({ world, params }) =>
    found(world.programmes.find((p) => p.id === params[0])),
  ),
  route("PUT", `${A}/programmes/{}/curriculum/order`, "academy.programmes.manage", ({ world, params, body }) => {
    const programme = world.programmes.find((p) => p.id === params[0]);
    if (!programme) return notFound;
    const order = body.moduleIds as string[];
    programme.modules.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    return ok({});
  }),
  route("GET", `${A}/intakes`, "academy.intakes.manage", ({ world }) => ok(intakeList(world))),
  route("POST", `${A}/intakes`, "academy.intakes.manage", ({ world }) => ({ status: 201, data: world.intake.intake })),
  route("GET", `${A}/intakes/{}`, "academy.intakes.manage", ({ world, params }) =>
    found(params[0] === world.intake.intake.id ? world.intake : undefined),
  ),
  route("POST", `${A}/intakes/{}/transitions`, "academy.intakes.publish", ({ world, body }) => {
    world.intake.intake.status = body.status as typeof world.intake.intake.status;
    return ok({});
  }),
  route("PATCH", `${A}/offerings/{}`, "academy.intakes.manage", ({ world, params, body }) => {
    Object.assign(world.intake.offerings.find((o) => o.id === params[0]) ?? {}, body);
    return ok({});
  }),
  route("GET", `${A}/locations`, "academy.locations.manage", ({ world }) => ok(world.locations)),
  route("GET", `${A}/editions`, "academy.editions.manage", ({ world }) => ok(world.editions)),

  // Enquiries and support
  route("GET", "/v1/admin/enquiries", "platform.enquiries.manage", ({ world, query }) =>
    list(
      enquiryList(world).filter((e) => !query.get("kind") || e.kind === query.get("kind")),
      query,
      (e) => `${e.fullName} ${e.organisation}`,
    ),
  ),
  route("GET", "/v1/admin/enquiries/{}", "platform.enquiries.manage", ({ world, params }) =>
    found(world.enquiries.find((e) => e.enquiry.id === params[0])),
  ),
  route("POST", "/v1/admin/enquiries/{}/status", "platform.enquiries.manage", ({ world, params, body }) => {
    const detail = world.enquiries.find((e) => e.enquiry.id === params[0]);
    if (!detail) return notFound;
    const status = body.status as typeof detail.enquiry.status;
    detail.enquiry.status = status;
    detail.allowedStatuses = status === "closed" ? ["in_progress"] : ["closed"];
    detail.history.unshift({
      id: detail.history.length + 1,
      occurredAt: new Date().toISOString(),
      actorEmail: "admin1@example.test",
      action: "enquiry.status_changed",
      data: { to: status, note: body.note },
    });
    return ok({ id: params[0], status });
  }),
  route("GET", "/v1/admin/support/summary", "platform.support.manage", () => ok(supportSummary)),
  route("GET", "/v1/admin/support/contributions", "platform.support.manage", ({ world, query }) =>
    list(contributionList(world), query, (c) => `${c.fullName} ${c.reference}`),
  ),
  route("GET", "/v1/admin/support/contributions/{}", "platform.support.manage", ({ world, params }) =>
    found(world.contributions.find((c) => c.contribution.id === params[0])),
  ),
  route("POST", "/v1/admin/support/contributions/{}/check", "platform.support.manage", () =>
    ok({ status: "succeeded", refunds: 0 }),
  ),

  // Platform
  route("GET", "/v1/admin/users", "platform.users.manage", ({ world }) => ok(world.users)),
  route("PUT", "/v1/admin/users/{}/permissions", "platform.users.manage", ({ world, params, body }) => {
    const user = world.users.find((u) => u.id === params[0]);
    if (!user) return notFound;
    user.permissions = body.permissions as Permission[];
    return ok({});
  }),
  ...(["suspension", "reactivation"] as const).map((change) =>
    route("POST", `/v1/admin/users/{}/${change}`, "platform.users.manage", ({ world, params }) => {
      const user = world.users.find((u) => u.id === params[0]);
      if (!user) return notFound;
      user.status = change === "suspension" ? "suspended" : "active";
      return none;
    }),
  ),
  route("GET", "/v1/admin/invitations", "platform.users.manage", ({ world }) => ok(world.invitations)),
  route("POST", "/v1/admin/invitations", "platform.users.manage", ({ world, body }) => {
    world.invitations.unshift({
      ...world.invitations[0],
      id: id(9, 101),
      email: String(body.email),
      displayName: String(body.displayName),
      permissions: body.permissions as string[],
    });
    return { status: 201, data: {} };
  }),
  route("DELETE", "/v1/admin/invitations/{}", "platform.users.manage", ({ world, params }) => {
    const invitation = world.invitations.find((i) => i.id === params[0]);
    if (!invitation) return notFound;
    invitation.status = "revoked";
    return none;
  }),
  route("GET", "/v1/admin/settings", "platform.settings.manage", ({ world }) => ok(world.settings)),
  route("PUT", "/v1/admin/settings/{}", "platform.settings.manage", ({ world, params, body }) => {
    const setting = world.settings.find((s) => s.key === decodeURIComponent(params[0]));
    if (!setting) return notFound;
    setting.value = body.value;
    return ok({});
  }),
  route("GET", "/v1/admin/audit", "platform.audit.read", ({ world, query }) => {
    const limit = Number(query.get("limit") ?? 50);
    const cursor = Number(query.get("cursor") ?? Infinity);
    const rest = world.audit.filter((event) => event.id < cursor);
    const events = rest.slice(0, limit);
    return ok({ events, nextCursor: rest.length > limit ? events[events.length - 1].id : null });
  }),
];

const readBody = async (request: IncomingMessage) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
};

/* Which session a token belongs to. Read, not verified: this server holds nothing worth protecting. */
function sessionId(request: IncomingMessage): string | null {
  const payload = /^Bearer [^.]+\.([^.]+)\./.exec(request.headers.authorization ?? "")?.[1];
  if (!payload) return null;
  return (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sid?: string }).sid ?? null;
}

function answer(request: IncomingMessage, response: ServerResponse, reply: Reply) {
  const requestId = String(request.headers["x-request-id"] ?? "stub-request");
  response.writeHead(reply.status ?? 200, {
    "content-type": "application/json",
    "x-request-id": requestId,
    "access-control-allow-origin": request.headers.origin ?? "*",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE",
    "access-control-allow-headers": "authorization,content-type,x-request-id,idempotency-key",
    "access-control-expose-headers": "x-request-id",
    "access-control-max-age": "600",
    "cache-control": "no-store",
  });
  if (reply.status === 204) return response.end();
  response.end(JSON.stringify(reply.error ? { error: { ...reply.error, requestId } } : { data: reply.data ?? null }));
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", "http://stub");
  const method = request.method ?? "GET";
  if (method === "OPTIONS") return answer(request, response, none);
  if (url.pathname === "/health") return answer(request, response, ok("ok"));

  const control = /^\/__stub\/([^/]+)$/.exec(url.pathname);
  if (control) {
    const existing = sessions.get(control[1]);
    if (method === "PUT") {
      const setup = (await readBody(request)) as Setup;
      if (setup.keep && existing) {
        if (setup.permissions) existing.permissions = setup.permissions;
        if (setup.access) existing.access = setup.access;
        if (setup.faults) existing.faults = setup.faults;
      } else sessions.set(control[1], newSession(setup));
    }
    return answer(request, response, ok(sessions.get(control[1])?.log ?? []));
  }

  const sid = sessionId(request);
  if (!sid) return answer(request, response, refuse(401, "unauthenticated", "Sign in to continue."));
  if (!sessions.has(sid)) sessions.set(sid, newSession());
  const session = sessions.get(sid)!;
  const body = await readBody(request);

  const reply = await (async (): Promise<Reply | null> => {
    const fault = session.faults.find(
      (f) =>
        f.times !== 0 &&
        (f.exact ? url.pathname === f.path : url.pathname.startsWith(f.path)) &&
        (f.method ?? method) === method,
    );
    if (fault) {
      if (fault.times !== undefined) fault.times -= 1;
      if (fault.delayMs) await new Promise((resolve) => setTimeout(resolve, fault.delayMs));
      if (fault.status === 0) return null;
      if (fault.status)
        return refuse(fault.status, fault.code ?? "unavailable", fault.message ?? "Unavailable.", fault.details);
    }
    if (session.access === "unverified") return refuse(401, "unauthenticated", "Sign in to continue.");
    if (session.access === "suspended") return refuse(403, "forbidden", "You do not have access.");
    if (url.pathname === "/v1/admin/me") {
      return ok({
        adminUserId: ADMIN_ID,
        email: "admin1@example.test",
        displayName: "Test Administrator",
        permissions: session.permissions,
      });
    }
    for (const [routeMethod, pattern, permission, run] of ROUTES) {
      const match = routeMethod === method ? pattern.exec(url.pathname) : null;
      if (!match) continue;
      if (permission && !session.permissions.includes(permission))
        return refuse(403, "forbidden", "You do not have permission to do this.");
      return run({ params: match.slice(1), query: url.searchParams, body, session, world: session.world });
    }
    return refuse(404, "not_found", `The stand-in API has no ${method} ${url.pathname}.`);
  })();

  session.log.push({
    method,
    path: url.pathname,
    query: url.search,
    status: reply ? (reply.status ?? 200) : 0,
    ...(method === "GET" ? {} : { body }),
  });
  if (!reply) return request.socket.destroy();
  answer(request, response, reply);
}

createServer((request, response) => {
  handle(request, response).catch((error: unknown) => {
    console.error(error);
    answer(request, response, refuse(500, "internal_error", "The stand-in API failed."));
  });
}).listen(PORT, "127.0.0.1", () => console.log(`Stand-in Huzali API on http://127.0.0.1:${PORT}`));

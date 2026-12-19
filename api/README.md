# Huzali API

The backend for Huzali: the Academy public website (huzali.academy), the
administration portal (admin.huzali.com) and, later, Huzali Beauty World
(huzali.com). It owns the operational database, its migrations, business
rules, authorization and auditing. Frontends talk to it only over HTTP,
through the OpenAPI contract in `openapi.json`.

Node 22 · Fastify 5 · TypeScript · PostgreSQL (Neon) · Drizzle · Zod ·
Clerk Backend SDK · Vitest · Pino.

## Running locally

```bash
cp .env.example .env    # then fill in values (see below)
npm install
npm run dev             # http://localhost:4000, docs at /docs
```

| Command                                                                 | What it does                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                           | Watch mode with `.env`                                                                                                                                                                                                                                        |
| `npm run build` / `npm start`                                           | Bundle to `dist/` and run it                                                                                                                                                                                                                                  |
| `npm test`                                                              | All tests in an in-process PostgreSQL (PGlite); nothing external                                                                                                                                                                                              |
| `npm run test:postgres`                                                 | Concurrency and workflow tests on a real server (`TEST_DATABASE_URL`): each run creates and drops its own temporary database                                                                                                                                  |
| `npm run typecheck` / `lint` / `format`                                 | TypeScript, ESLint, Prettier                                                                                                                                                                                                                                  |
| `npm run openapi`                                                       | Regenerate `openapi.json` (no database or credentials needed)                                                                                                                                                                                                 |
| `npm run db:generate` / `db:check` / `db:migrate`                       | Drizzle migrations                                                                                                                                                                                                                                            |
| `npm run maintenance`                                                   | Scheduled job (hourly; every 10 minutes once payments are live): retry stored Paystack webhooks, verify payments in progress, lapse unpaid applications, prune rate limits. One run at a time (advisory lock, direct connection); see docs/production.md §5.3 |
| `npm run admin:invite-first -- --email … --name … --confirm-database …` | Invite the first administrator                                                                                                                                                                                                                                |
| `npm run admin:grant-permission -- --permission … --confirm-database …` | Grant a newly added permission to every active administrator who manages administrators (audited)                                                                                                                                                             |

Environment variables are validated at start-up (`src/config/env.ts`); errors
name the variable, never its value. Locally, use the Clerk **development**
instance (`sk_test_…`). Without Clerk keys the public API works and
`/v1/admin` answers 503.

## Layout

```
src/
  app.ts, server.ts      app factory (testable) and process entry (listen, graceful shutdown)
  config/                environment validation
  database/              connection lifecycle and Drizzle schema
  auth/                  actor resolution, permissions, admin transactions, Clerk identity
  plugins/admin-auth.ts  session-token verification for /v1/admin
  http/                  route helpers (docs from Zod schemas, envelopes) and error mapping
  routes/                health and /v1 routes: thin translation to service calls
  modules/               business services: academy, admissions, enrollment, finance,
                         payments (Paystack), overview (dashboard), enquiries
                         (partnership and contact forms), administrators, settings,
                         audit
  shared/                errors, money, dates, phone numbers, validation, rate limiting
drizzle/                 migrations (applied history: never edit or regenerate)
tests/                   unit, integration (PGlite), api (HTTP), postgres (real server)
```

It is a modular monolith: one deployable, with each business area in its own
module. Beauty World will be added as new modules and `/v1/*/beauty` routes.

## API conventions

- Versioned under `/v1`. `/v1/public/academy/*` needs no sign-in;
  `/v1/admin/*` needs a Clerk session token (`Authorization: Bearer`).
  `/v1/public/beauty` and `/v1/admin/beauty` are reserved.
- Success: `{ "data": … }`. Failure: `{ "error": { code, message, details?, requestId } }`
  with 400 `validation_failed`, 401 `unauthenticated`, 403 `forbidden`,
  404 `not_found`, 409 `conflict` / `invalid_transition`, 413, 415,
  429 `rate_limited` (with `Retry-After`), 503 `unavailable`, 500 `internal_error`.
- `x-request-id` is accepted (if well-formed) or generated, echoed on every
  response, included in error bodies and logs.
- Idempotency: public applications by `submissionKey`; online payments by
  Paystack reference and transaction ID (a redelivered webhook or repeated
  check records nothing twice). The `Idempotency-Key` header is accepted for
  future non-repeatable admin actions.
- Every input is validated by the service's own Zod schema; the same schemas
  generate the OpenAPI document, so documentation and validation cannot drift.

## Security model

- **Identity**: Clerk session tokens verified with the Clerk Backend SDK:
  signature, expiry, issuer (from the publishable key), authorized party
  (`ADMIN_URL`), active session status. JWT-template tokens are refused.
- **Authorization** is in the database: the Clerk user must map to an
  active `admin_users` row; each service checks its permission, and re-checks
  the administrator's status and permission inside its transaction. Self-
  suspension and removing the last administrator manager are refused.
- **CORS** per path: public Academy routes accept only `ACADEMY_URL`, admin
  routes only `ADMIN_URL`; no wildcards, no credentials (bearer tokens, so
  CSRF does not apply).
- 32 KB JSON bodies, Helmet headers, `no-store` by default, generic 500s.
- Logs carry method, path (no query string), status and request id; no
  bodies, IP addresses or authorization headers.
- Public endpoints are rate-limited per client in the database (limits are
  operational settings); client addresses are stored only as keyed hashes.
- Every change is audited in the same transaction, without applicant
  personal data.

## Permissions

`<namespace>.<resource>.<action>`, defined with descriptions in
`src/auth/permissions.ts` and served at `GET /v1/admin/permissions`.

| Permission                    | Allows                                                 |
| ----------------------------- | ------------------------------------------------------ |
| `academy.locations.manage`    | Training locations                                     |
| `academy.programmes.manage`   | Programmes and curriculum                              |
| `academy.editions.manage`     | Editions                                               |
| `academy.intakes.manage`      | Intakes, programme offerings, capacities, classes      |
| `academy.intakes.publish`     | Publish, suspend, close, reopen, cancel intakes        |
| `academy.fees.manage`         | Registration and tuition fees; waivers                 |
| `academy.applications.read`   | Applications and applicant details (each view audited) |
| `academy.applications.review` | Review and admission decisions                         |
| `academy.payments.manage`     | Online payments, Paystack re-checks, payment issues    |
| `academy.enrollments.manage`  | Enrolment and class assignment                         |
| `platform.enquiries.manage`   | Partnership and contact enquiries (each view audited)  |
| `platform.settings.manage`    | Operational settings                                   |
| `platform.audit.read`         | Audit log                                              |
| `platform.users.manage`       | Administrators, invitations, permissions, suspension   |

Stored names outside the catalogue grant nothing. `beauty.*` arrives with
Beauty World's modules; `finance.*` only if money handling becomes
cross-business.

## Database and migrations

This service exclusively owns the schema. Migrations `0000` and `0001` are
applied history and must never be edited or regenerated; every change is a
new migration (`npm run db:generate`), reviewed, then applied with the
guarded command:

```bash
npm run db:migrate                                      # dry run: target, applied, pending
npm run db:migrate -- --apply --confirm <database>@<neon-branch-id>
```

It reads the database name and Neon branch id from the server, refuses to
run unless `--confirm` matches them exactly, and stops if an applied
migration matches no local file. Take a Neon branch snapshot (or rely on
point-in-time restore) before applying to production; never apply
automatically on deploy.

**Roles.** `docs/database/least-privilege-roles.sql` (applied to production
`huzali_db` on 2026-12-19) creates `huzali_migrator` (owns the schema, used only for
migrations) and `huzali_runtime` (what the API connects as: rows only, no
DDL, no audit rewrites, DELETE on six tables only). Verified by
`tests/postgres/runtime-role.test.ts` on a disposable database.

**Connections.** `sslmode=verify-full` (certificate chain and host name
checked; node-postgres already treats `require` this way, explicit is
future-proof) and SCRAM channel binding (enabled in code, since
node-postgres ignores the `channel_binding` URL parameter).

**Tests never touch operational data**: `npm test` runs in-process
(PGlite); `test:postgres` creates and drops its own `huzali_test_*`
databases and refuses a `TEST_DATABASE_URL` naming an operational database.

**PostgreSQL version.** Production runs PostgreSQL 18 (Neon), which is the
compatibility target; run `test:postgres` against PostgreSQL 18. On
PostgreSQL 15 the concurrency and workflow suites fail while creating their
temporary database: the test helper applies all migrations in one
transaction, and PostgreSQL 15 refuses to use an enum value added earlier in
that same transaction (`55P04`, "New enum values must be committed before
they can be used"). This affects the test helper only. `npm run db:migrate`
applies each migration in its own transaction, and works on 15 and 18.
The runtime-role and maintenance suites, which use pre-migrated databases,
pass on both.

Operational choices (intake dates, fees, capacities, privacy notice version,
rate limits, retention) are data, managed through the admin API, never code.

## Online payments (Paystack)

Applicants pay the registration fee on Paystack's hosted checkout. Money is
recorded only from Paystack's own answer (`GET /transaction/verify`), never
from the browser's return or by staff: there is no "mark as paid".

- Configure with `PAYSTACK_SECRET_KEY` and `PAYSTACK_MODE` (`test` or
  `live`); see `.env.example`. Without a key, intakes still show and online
  payment reports itself unavailable.
- A payment counts only when reference, amount, currency and mode all
  match. Anything else becomes a payment issue for staff
  (Finance → Payments), and nothing is recorded as paid.
- Webhooks arrive at `POST /v1/webhooks/paystack` (signature checked,
  stored, then processed). `npm run maintenance` retries them and verifies
  payments still in progress, so a missed webhook is never lost.
- An application is never lapsed while a payment is unresolved; money that
  arrives after closing is kept and raised as an issue.

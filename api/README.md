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

| Command                                                                 | What it does                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                           | Watch mode with `.env`                                                                                                                                                                                                                                                                                                                             |
| `npm run build` / `npm start`                                           | Bundle to `dist/` and run it                                                                                                                                                                                                                                                                                                                       |
| `npm test`                                                              | Unit, service and HTTP tests on an in-process PostgreSQL (PGlite); nothing external                                                                                                                                                                                                                                                                |
| `npm run test:postgres` / `test:all`                                    | The real PostgreSQL 18 suites, on a throwaway server they start themselves / everything. See [docs/testing.md](docs/testing.md)                                                                                                                                                                                                                    |
| `npm run typecheck` / `lint` / `format`                                 | TypeScript, ESLint, Prettier                                                                                                                                                                                                                                                                                                                       |
| `npm run openapi` / `openapi:check`                                     | Regenerate `openapi.json` / fail if it is out of date (no database or credentials needed)                                                                                                                                                                                                                                                          |
| `npm run db:generate` / `db:check` / `db:migrate`                       | Drizzle migrations                                                                                                                                                                                                                                                                                                                                 |
| `npm run maintenance`                                                   | Scheduled job (hourly; every 10 minutes once payments are live): retry stored Paystack webhooks, verify payments in progress, check refunds and disputes (read only), lapse unpaid applications, prune rate limits, redact closed applications. One run at a time (advisory lock, direct connection); see [docs/operations.md](docs/operations.md) |
| `npm run admin:invite-first -- --email … --name … --confirm-database …` | Invite the first administrator                                                                                                                                                                                                                                                                                                                     |
| `npm run admin:grant-permission -- --permission … --confirm-database …` | Grant a newly added permission to every active administrator who manages administrators (audited)                                                                                                                                                                                                                                                  |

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
                         payments (Paystack), support (contributions), maintenance
                         (scheduled job), overview (dashboard), enquiries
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
| `platform.support.manage`     | Support contributions and contributors' details        |
| `platform.settings.manage`    | Operational settings                                   |
| `platform.audit.read`         | Audit log                                              |
| `platform.users.manage`       | Administrators, invitations, permissions, suspension   |

**`platform.users.manage` is full trust.** Its holder can give any
administrator any permission, including themselves, and invite new ones. This
is the approved design (December 2026) and an accepted risk: grant it only to
people trusted with everything. What limits it: the permission is checked on
the server and again inside each transaction, every change is audited with who
made it, nobody can suspend themselves, and the last administrator who holds
it cannot lose it. Review its holders whenever staff change.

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
(PGlite); `test:postgres` uses a throwaway server, or creates and drops its own
`huzali_test_*` databases on the one you name, never an operational database.

Migrations are applied by `src/database/apply-migrations.ts`, everywhere
(`npm run db:migrate`, and every test database): one transaction per
migration, the same bookkeeping as drizzle's migrator, and no
`CREATE SCHEMA` once the `drizzle` schema exists, so the least-privilege
`huzali_migrator` role needs no database-level CREATE. Tests compare it
with drizzle's own migrator.

**PostgreSQL version.** Production runs PostgreSQL 18 (Neon), which is the
compatibility target; run `test:postgres` against PostgreSQL 18. The
runtime-role and maintenance suites also pass on PostgreSQL 15. (Test
databases used to be migrated in one transaction, which PostgreSQL 15
refuses when a migration uses an enum value an earlier one added,
`55P04`; they now commit one migration at a time.)

Load env files into Node with `node --env-file=.env …`, never with a shell
`source`: an unquoted `&` in a connection string makes the shell print the
value. Files a shell must source (`~/huzali-prod.env`) hold single-quoted
values only.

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
- One checkout per fee. `startCheckout` confirms earlier checkouts with
  Paystack, then checks the fee again and records the new attempt under a lock
  on the application and fee. After Paystack creates the checkout, the fee is
  checked once more before the address is handed out. No lock is held while
  waiting for Paystack. A partial unique index backs this up.
- We know of no way to cancel a checkout already handed out, so an applicant can still pay two of them, for example in an old tab.
  Both payments are recorded; the second pays no fee and is raised as
  `duplicate_success` for staff. Earlier checkouts are watched for 48 hours.
- Refunds and disputes (migration 0008) are recorded from Paystack's
  `refund.*` and `charge.dispute.*` webhooks, the maintenance job's checks,
  and the staff "Check with Paystack" button. Each is looked up through
  Paystack's API, never trusted from the webhook body. A processed refund
  is applied once, within what is left of the payment: it comes out of the
  payment's unallocated money first, then off its own allocations (other
  fees before registration), so money never moves between fees. A full
  refund marks the payment `refunded`. A dispute changes no balance; money
  returned through it is a refund. Payments, allocations and audit
  history are kept. Applications and enrolments are never changed
  automatically: each refund or dispute raises an issue, which staff
  resolve with an outcome (`payment_reopened` starts a new payment window;
  `refer_to_admissions` keeps payment closed and stops lapsing;
  `fee_not_outstanding`; for a lost dispute, `payment_reversed` after a
  staff reversal). A resolved dispute that Paystack did not decline can't
  be acknowledged while the payment still counts money the customer got
  back; the job rechecks it every 10 minutes until the refund is recorded,
  or staff reverse the payment. After a referral to admissions, staff with
  `academy.payments.manage` can reopen payment (reason required, new
  window, audited, no status change). Unallocated money (for example a
  second payment) is allocated only by staff, to an outstanding fee of the
  same application, within what the payment holds and the fee owes, with a
  reason and a request key that makes retries harmless. The API never
  starts a refund. Webhook processing
  errors are stored and logged as error type, SQLSTATE and constraint
  only.

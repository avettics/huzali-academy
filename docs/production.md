# Production runbook

How Huzali's production platform is set up, in the order to do it. Secrets
(keys, passwords, connection strings) go only into each platform's variable
settings or a temporary file you delete afterwards. Never put them in this
repository, a chat, a screenshot or a log.

| Name | Serves | Platform |
|---|---|---|
| `huzali.academy` → `www.huzali.academy` | Academy website | Vercel `huzali-academy` |
| `admin.huzali.com` | Admin | Vercel `huzali-admin-side` |
| `api.huzali.com` | API (Fastify) | Railway |
| `clerk.huzali.com` + Clerk records | Clerk production instance (primary domain `huzali.com`, verified) | Clerk |
| `huzali.com` | Reserved for the Beauty World website | not yet |
| Neon `huzali-production` / `huzali_db` (Frankfurt) | Production database | Neon |
| Neon development project | Development only | Neon |

The procedures marked **(rehearsed)** were run end to end on a throwaway
PostgreSQL with a non-superuser owner, as on Neon, on 16 Dec 2026:

- migration dry run and apply
- roles script
- migrator dry run
- least-privilege tests (3/3)
- production server start
- maintenance job

---

## 0. Containment: take the current API off development data

The API at `api.huzali.com` is connected to the development database. Nothing outside has written to it: a review of everything since 15 Dec 21:10 UTC found only local test activity. But it shows test records and would accept submissions.

1. **Cut the data connection (guaranteed).** In the Neon **development** project, open Roles and reset the password of `neondb_owner`, the role in every development connection string.
   - New connections fail at once. Connections already open survive a password change, so end them too. In the Neon SQL Editor of the development project (database `huzali_academy_db`), run:

     ```sql
     SELECT pg_terminate_backend(pid) FROM pg_stat_activity
     WHERE usename = 'neondb_owner' AND pid <> pg_backend_pid();
     ```

     The API then gets no data: `/ready` answers 503. Nothing is deleted.
   - This is also rotation item R1 (section 8).
2. **Take the service off the domain.** In Railway, on the API service:
   - delete the `DATABASE_URL` variable, so a restart can't reconnect, and
   - remove or stop the active deployment from its deployment menu.
   - If your dashboard lacks a stop action, removing the custom domain `api.huzali.com` from the service has the same public effect. That changes Railway only, not DNS.
3. **Verify:** `curl -s https://api.huzali.com/v1/public/academy/intakes` must no longer return the "Sample Intake (test data)" intake.
4. **Locally:** put the new development password into `api/.env` (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `TEST_DATABASE_URL`).

The API comes back in step 4.7, on the production database.

---

## 1. Academy website (Vercel `huzali-academy`)

- **Root Directory:** `academy`.
- **`NEXT_PUBLIC_API_URL`:** **unset** in Production until launch is approved.
  - While unset, admissions, the forms and the privacy notice stay off, and `/apply` redirects to `/admissions`.
  - On launch, set it to `https://api.huzali.com` and redeploy. It is built into the site, so a redeploy is required.
- **Independent builds:** Settings → Git → Ignored Build Step, command:

  ```
  git diff --quiet HEAD^ HEAD -- .
  ```

  It runs inside the root directory, and exit code 0 (no changes there) skips the build.
- **Headers:** security headers and the CSP come from `academy/next.config.ts`.

## 2. Admin (Vercel `huzali-admin-side`)

- **Root Directory:** `admin`. Use the same Ignored Build Step.
- **Variables (Production):**
  - `NEXT_PUBLIC_SITE_URL=https://admin.huzali.com`
  - `NEXT_PUBLIC_API_URL=https://api.huzali.com`
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`: production `pk_live_…`, frontend API `clerk.huzali.com`
  - `CLERK_SECRET_KEY`: production `sk_live_…`
  - `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up`
  - both `…_FALLBACK_REDIRECT_URL=/`
  - `NEXT_PUBLIC_CLERK_KEYLESS_DISABLED=true`
- **CSP:** the Clerk host in the CSP is read from the publishable key at build time, so redeploy after changing keys.

---

## 3. Shell safety for production commands

Production credentials are needed locally for three one-off commands (sections 4.4, 4.5 and 4.6). Keep them in a temporary file outside the repository, load them into a subshell only, and delete the file afterwards:

```bash
umask 077
nano ~/huzali-prod.env        # paste the values (format below), save
( set -a; . ~/huzali-prod.env; set +a; cd ~/Projects/huzali/api; <command> )
shred -u ~/huzali-prod.env    # when finished
```

Values already in the environment take precedence over `api/.env`, so these commands act on production while your development `.env` stays untouched. This was confirmed in the rehearsal.

`~/huzali-prod.env` holds only what a step needs. Wrap every value in **single quotes**: an unquoted `&` in a Neon URL breaks loading the file into the shell. Percent-encode passwords that contain special characters.

Use `sslmode=verify-full`. The `pg` library warns that `require` currently behaves as `verify-full` but will become weaker in its next major version.

```
DATABASE_URL_UNPOOLED='postgresql://<role>:<password>@<endpoint>.<region>.aws.neon.tech/huzali_db?sslmode=verify-full&channel_binding=require'
DATABASE_URL='postgresql://huzali_runtime:<password>@<endpoint>-pooler.<region>.aws.neon.tech/huzali_db?sslmode=verify-full&channel_binding=require'
NODE_ENV=production
CLERK_SECRET_KEY=sk_live_…
CLERK_PUBLISHABLE_KEY=pk_live_…
RATE_LIMIT_SECRET=<the production value>
ACADEMY_URL=https://www.huzali.academy
ADMIN_URL=https://admin.huzali.com
API_URL=https://api.huzali.com
```

## 4. Production database (Neon `huzali-production`) **(rehearsed)**

### 4.1 Create the project
1. In Neon, create a project named `huzali-production`:
   - region AWS Europe Central 1 (Frankfurt)
   - database name `huzali_db`
   - the same Postgres major version as the development project
2. Don't import or branch from the development project. The database starts empty.
3. From Connect, note the owner role (usually `neondb_owner`) and its **direct** connection string. That's the only time the owner role is used.

### 4.2 Apply the migrations (as the owner)
The roles script hands existing objects over to the migrator, so the schema must exist first.

1. Put the **owner's direct** URL in `DATABASE_URL_UNPOOLED` in `~/huzali-prod.env`, then do a dry run:

   ```bash
   ( set -a; . ~/huzali-prod.env; set +a; cd ~/Projects/huzali/api; npm run db:migrate )
   ```

   Expect `Target: huzali_db@br-…  (role neondb_owner)`, with all 8 migrations (0000–0007) PENDING.

2. Apply, using the target exactly as printed:

   ```bash
   ( set -a; . ~/huzali-prod.env; set +a; cd ~/Projects/huzali/api; npm run db:migrate -- --apply --confirm huzali_db@<branch-id> )
   ```

   Expect `Applied 8 migration(s) to huzali_db@<branch-id>.`

### 4.3 Create the roles and their privileges
1. Run the roles script as the owner, using the same direct URL:

   ```bash
   psql "<owner direct URL>" -v ON_ERROR_STOP=1 -f ~/Projects/huzali/api/docs/database/least-privilege-roles.sql
   ```

2. Set both passwords with the helper `~/huzali-prod-roles.sh`, which is kept outside the repository. Run it in your own terminal:

   ```bash
   bash ~/huzali-prod-roles.sh --check   # read-only: which roles have a password, which saved URLs work
   bash ~/huzali-prod-roles.sh           # sets any missing password, then signs in as each role
   ```

   **Don't use psql `\password` on Neon.** It hashes the password on your machine (SCRAM) and sends the hash. Neon's control plane rejects that with "Neon only supports being given plaintext passwords". Neon has to receive the plaintext password in `ALTER ROLE … WITH PASSWORD`, so the helper sends it that way:
   - **Generation and storage.** Each password comes from `openssl rand -hex 32`. It is never printed and is saved only in `~/huzali-prod.env` (mode 600) as `MIGRATOR_DATABASE_URL` (direct host) and `RUNTIME_DATABASE_URL` (pooler host). Both use `sslmode=verify-full&channel_binding=require`.
   - **Transport.** The statement reaches psql on stdin as a psql variable, never as a command-line argument. Connection details are passed as `PG*` environment variables in a subshell, so no password appears in process listings or shell history. The session is TLS `verify-full` against the system CA bundle. Errors print in terse form, so a failed statement isn't echoed.
   - **Target guard.** The helper refuses to run unless the connection is `huzali_db` on branch `br-jolly-pine-bhqtsc3g`.
   - **Sign-in check.** After setting a password, it signs in as that role, retrying for up to 30 s while Neon propagates the change. It records the URL only once sign-in works.
   - **Resuming.** It is safe to rerun after a failure. A role whose saved URL already works is skipped. Any other role gets a new password, which replaces the old one. It never creates roles or changes privileges.
   - **Residual risk.** Neon (the server side) receives the plaintext password, by design. Statement logging on Neon's side is outside our control. Keep `log_statement` at its default, and rotate under R6 if a password is ever suspected exposed.

3. Check the result:

   ```bash
   psql "<owner direct URL>" -Atc "select tableowner, count(*) from pg_tables where schemaname in ('public','drizzle') group by 1"
   psql "<owner direct URL>" -Atc "select rolname, rolsuper, rolcreaterole, rolcreatedb, rolconnlimit from pg_roles where rolname like 'huzali_%'"
   ```

   Expect:
   - `huzali_migrator|26`
   - `huzali_migrator|f|f|f|-1`
   - `huzali_runtime|f|f|f|40`

From now on:
- `huzali_migrator` (direct URL) runs migrations.
- `huzali_runtime` (pooled URL) is the API.
- The owner role isn't used again.

### 4.4 Verify the database identity and schema
Set `DATABASE_URL_UNPOOLED` to the **migrator's direct** URL, then run:

```bash
( set -a; . ~/huzali-prod.env; set +a; cd ~/Projects/huzali/api; npm run db:migrate )
```

Expect `Target: huzali_db@<branch-id> (role huzali_migrator)`, all 8 listed as applied, and `Nothing to apply.`

Future migrations use this same command, first without and then with `--apply --confirm`, before deploying code that needs them.

**No database-level grant is needed (finding F16, resolved in code).** drizzle's own migrator always runs `CREATE SCHEMA IF NOT EXISTS "drizzle"`, which PostgreSQL checks against CREATE on the *database* even when the schema exists, so `--apply` as `huzali_migrator` would fail with `42501`. (The `Nothing to apply.` check above passed only because nothing was pending.) `npm run db:migrate` now uses `src/database/apply-migrations.ts` instead:
- it creates the `drizzle` schema and table only when missing (a new database is set up by the owner, as in §4.2)
- it records exactly what drizzle records (same hash and timestamp; tested against drizzle's migrator in both directions)
- it commits one migration per transaction

So `huzali_migrator` keeps only CONNECT (and PUBLIC's TEMP) on the database, and the roles script is unchanged.

Rehearsed on a disposable PostgreSQL database, following production's exact history:
1. Migrations 0000–0007 with drizzle's own migrator, as owner.
2. The roles script, as in §4.3.
3. A dry run as `huzali_migrator` (0008 PENDING).
4. `--apply --confirm` as `huzali_migrator`, with no extra grant.

Results:
- **Privileges:** compared before and after 0008, the only changes are the two new tables. Both are owned by `huzali_migrator`; `huzali_runtime` gets SELECT/INSERT/UPDATE and no DELETE on them. The migrator's role attributes, memberships and database privileges are unchanged, and the runtime role gained nothing on existing tables.
- **Tests:** a second run applies nothing, and the runtime-role and maintenance-process suites pass on the upgraded database.
- **Previous build:** the build running now (`4977c9e`) passes its own 146 integration and unit tests on the 0008 schema.

**Migration 0008 (refunds and disputes), pending approval.** It creates new objects only and leaves existing rows untouched:
- the `refunded` payment status
- `payment_refunds` and `payment_disputes` (no deletes; amounts, references and final statuses are immutable, enforced by triggers)
- five reconciliation issue kinds, plus a recorded resolution outcome
- allocation caps that subtract applied refunds
- an issue's refund or dispute can no longer be changed
- `payment_reopenings` (staff reopening payment after a referral to admissions; insert only)
- staff allocation columns on `payment_allocations` (`allocated_by_admin_id`, `reason`, `request_key`, unique key; immutable once written)

Its enum additions are `IF NOT EXISTS`, so it can be applied again after an emergency rollback.

**Migration runner safeguards** (`src/database/apply-migrations.ts`, tested on PGlite and real PostgreSQL):
- **One run at a time.** Each run holds a session advisory lock (key `4812031508`) on its direct connection. A concurrent run waits, then sees what the first applied (four concurrent runs on an empty database: every migration applied and recorded exactly once). `npm run db:migrate` refuses a pooled (`-pooler`) host, where a session lock would not hold.
- **History integrity.** Before anything runs, it refuses if an applied migration matches no local file, if a file was edited after it was applied (hash), or if an older migration is missing below the newest applied one. Nothing is changed when it refuses.
- **Failure recovery.** Each migration is one transaction with its bookkeeping row. A failing migration leaves no objects and no row, and the lock is released; fixing the file and running again applies it once.

The staging rehearsal (below) is still required before production approval.

**Upgrade sequence** (staging first, then production; each step only with approval):
1. In Neon, create a branch of the database named `pre-0008-<date>` as the restore point. Neon branches are copy-on-write; confirm the plan has a branch to spare. Note the time; the Free plan's 6-hour point-in-time window is a second fallback.
2. Dry run as `huzali_migrator` (`DATABASE_URL_UNPOOLED` = the migrator's direct URL). Expect 0000–0007 applied and 0008 PENDING.
3. `npm run db:migrate -- --apply --confirm <database>@<branch-id>`. Expect `Applied 1 migration(s)`.
4. Dry run again. Expect `Nothing to apply.`
5. Deploy the API and maintenance builds that use 0008.
6. Check `/ready`, the admin Finance → Payments page, and one maintenance run (`refundChecks` and `disputeChecks` are skipped while there is no Paystack key).

**Rollback and recovery:**

| Situation | Action |
|---|---|
| The new build misbehaves | Redeploy the previous build. It runs unchanged on the 0008 schema (tested), so the schema stays. This is the normal rollback. |
| Step 3 fails | Nothing to undo: each migration is one transaction, so a failure leaves 0007 exactly as it was (tested). Fix and repeat. |
| The 0008 schema itself must go, before any refund or dispute data exists | As `huzali_migrator`: `psql "$MIGRATOR_DIRECT_URL" -v ON_ERROR_STOP=1 -f api/docs/database/rollback-0008.sql`. One transaction. It refuses once 0008 holds any data. It leaves the unused enum labels, which PostgreSQL can't drop; everything else matches 0007 (tested), and 0008 can be applied again. |
| Data damaged, or 0008 holds data and must be undone | Restore from the `pre-0008` branch, or Neon's point-in-time restore within 6 hours. Financial history is never deleted by hand. |

### 4.5 Least-privilege tests
The tests write rows, so they refuse any database not named `huzali_roles_test*`. Never point them at `huzali_db`.

Run them in the **staging** Neon project (section 6), which uses the same scripts and roles, so no test database or test row ever exists in production.

1. In `huzali-staging`, create a disposable database `huzali_roles_test` owned by the owner role.
2. Repeat 4.2 and 4.3 on it, with URLs ending `/huzali_roles_test`.
3. Run:

   ```bash
   ( export TEST_RUNTIME_DATABASE_URL='<runtime URL …/huzali_roles_test>' TEST_MIGRATOR_DATABASE_URL='<migrator URL …/huzali_roles_test>'
     cd ~/Projects/huzali/api && npx vitest run tests/postgres/runtime-role.test.ts --test-timeout=300000 --hook-timeout=300000 )
   ```

   Expect `Tests 3 passed (3)`.
4. Drop `huzali_roles_test` afterwards.

The roles script and grants are identical in every project, so a pass in staging covers production.

### 4.6 First production administrator
Run this after the API is connected (4.7) and `https://api.huzali.com/ready` returns 200, so the invitation email can link to a working admin site. Use the wrapper `~/huzali-invite-first-admin.sh` (kept outside the repository) in your own terminal:

```bash
bash ~/huzali-invite-first-admin.sh
```

**Don't use `npm run admin:invite-first` for production.** That script loads `api/.env` with `tsx --env-file`, so any variable missing from your shell silently takes its **development** value. For example, a production invitation could be recorded in `huzali_db` but sent through the development Clerk instance.

The wrapper:
- runs the script with `tsx` directly, so `api/.env` is never read
- uses `RUNTIME_DATABASE_URL` from `~/huzali-prod.env`, and only if it is the runtime role's pooled `verify-full` URL to `huzali_db`
- refuses unless `/ready` returns 200
- reads the production publishable key from the live admin site and checks that it resolves to `clerk.huzali.com`
- asks for the production Clerk secret key at a hidden prompt, uses it for this run only, and never saves it
- asks for the administrator's full name, then waits for you to type `INVITE`
- passes `--confirm-database huzali_db --production`

- **Safeguards:** the script refuses to run if any administrator exists or has been invited, if `--confirm-database` doesn't match, or if live Clerk keys are given without `--production`.
- **Result:** Clerk emails the invitation, which links to `https://admin.huzali.com/sign-up`. Signing up with that address creates the administrator with every permission.
- **Expected state afterwards** (verified 2026-12-20):
  - 1 active `admin_users` row, linked to a production Clerk `user_…` id, with all 14 catalogue permissions
  - 1 `admin_invitations` row, `accepted`, with no inviter (the bootstrap)
  - 2 audit events: `admin_invitation.created` (system) and `admin_invitation.accepted` (the admin)
  - no other business records

  Ordinary sign-ins and reads aren't audited.
- **After that:** invite everyone else from the admin portal.

### 4.7 Connect Railway (API service variables)
Set the variables in section 5.2, with `DATABASE_URL` set to the **runtime role's pooled** URL. Copy secret values with `~/huzali-railway-copy.sh` (kept outside the repository), never by opening the file:

```bash
bash ~/huzali-railway-copy.sh RUNTIME_DATABASE_URL   # paste into Railway as DATABASE_URL
bash ~/huzali-railway-copy.sh RATE_LIMIT_SECRET      # generated and saved on first use
```

The helper:
- passes the value to `xclip` on stdin and never displays it
- refuses to copy a URL that isn't the runtime role's pooled `verify-full` URL
- refuses while a clipboard-history manager such as `xfce4-clipman` is running (quit it first, restart it afterwards)
- clears the clipboard after 60 s, or as soon as you press Enter

Redeploy, then check:

```bash
curl -s https://api.huzali.com/ready                          # {"data":{"status":"ok"}}
curl -s https://api.huzali.com/v1/public/academy/intakes      # {"data":[]}: empty, no test data
curl -s -o /dev/null -D - -X OPTIONS -H 'Origin: https://www.huzali.academy' \
  -H 'Access-Control-Request-Method: POST' https://api.huzali.com/v1/public/academy/applications \
  | grep -i access-control-allow-origin                       # https://www.huzali.academy
```

`/ready` 200 alone doesn't prove the right database: a development URL answers too. Seeing "Sample Intake", or an allowed origin other than `https://www.huzali.academy`, means the deployment is still running old variables. Railway stages variable edits until you apply and deploy them. Check the variables on the **production** environment of the service that owns `api.huzali.com`, apply the staged changes, and redeploy.

---

## 5. API on Railway **(rehearsed locally in production mode)**

### 5.1 Service settings
| Setting | Value |
|---|---|
| Source | `avettics/huzali-academy`, branch `main` |
| Root Directory | `/api` |
| Watch Paths | `/api/**` |
| Build command | `npm run build` (bundles `dist/server.js` and `dist/maintenance.js`) |
| Start command | `npm start` (`node --enable-source-maps dist/server.js`) |
| Port | Railway injects `PORT`; don't set it |
| Host | leave `HOST` unset (defaults to `0.0.0.0`) |
| Healthcheck path | `/ready` (200 only when the database answers, so a deploy with a broken database never goes live) |
| Domain | `api.huzali.com` |

### 5.2 Variables (validated at start-up; errors name the variable, never its value)
| Name | Value | Rule |
|---|---|---|
| `NODE_ENV` | `production` | enables the rules below |
| `LOG_LEVEL` | `info` | |
| `TRUST_PROXY_HOPS` | `2` | **Verified 2026-12-20** (see *Client address and rate limiting* below). Railway's edge replaces any client-supplied `X-Forwarded-For` with *client, proxy hop*; `2` takes the client. Don't change this without re-running the verification |
| `DATABASE_URL` | runtime role, **pooled** (`-pooler`) URL to `huzali_db` | required |
| `DATABASE_POOL_MAX` | `10` (default) | keep the API (10) plus maintenance (3) under the runtime role's 40 connections |
| `CLERK_SECRET_KEY` | production `sk_live_…` | required in production |
| `CLERK_PUBLISHABLE_KEY` | production `pk_live_…` | required in production; the token issuer `https://clerk.huzali.com` is derived from it |
| `CLERK_JWT_KEY` | optional PEM from Clerk | verifies tokens without a network call |
| `RATE_LIMIT_SECRET` | new random, 32+ characters | required; never a development value |
| `ACADEMY_URL` | `https://www.huzali.academy` | https required; the only CORS origin for `/v1/public/academy`; Paystack returns applicants to `…/apply/application` |
| `ADMIN_URL` | `https://admin.huzali.com` | https required; the only CORS origin for `/v1/admin`, and the only authorized party in Clerk tokens |
| `API_URL` | `https://api.huzali.com` | https required |
| `PAYSTACK_SECRET_KEY` | **unset** while staging runs the Paystack tests (Paystack has one test-mode webhook URL, which points at staging); later the live key, on approval | |
| `PAYSTACK_MODE` | `test` | must match the key |
| `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION` | `true` only while a test key is set | start-up refuses a test key in production without it |
| `PAYSTACK_WEBHOOK_SECRET`, `PAYSTACK_API_URL`, `PAYSTACK_CHECKOUT_HOSTS`, `API_DOCS`, `HOST`, `PORT` | unset | defaults are correct |

**Client address and rate limiting (verified 2026-12-20).** Rate limits are keyed on `HMAC-SHA256(RATE_LIMIT_SECRET, scope + client address)`. Railway's edge overwrites `X-Forwarded-For` (and `X-Real-IP`) with *client, proxy hop*, and the proxy hop rotates. So:
- with `TRUST_PROXY_HOPS=1`, the API saw Railway's proxy as the client: 5 identical requests produced 4 keys
- with `TRUST_PROXY_HOPS=2`, it sees the real client

Results with `2`, against the production API:

| Test | Result |
|---|---|
| 3 identical requests from one client | one key, count 3 |
| Key equals `HMAC(new secret, "paymentSubmissions\0" + the client's public IP)` | yes. This proves both the client address and the secret rotation |
| Forged `X-Forwarded-For` (single, two entries, duplicated header) and forged `X-Real-IP` | all counted against the real client; no forged-address keys created |
| Request 11 against `paymentSubmissions` (10 per 60 min) | `429 rate_limited`, `Retry-After` set, CORS header present |
| Forged headers after the limit | still `429` |

**Re-verify** after any change to Railway networking, a CDN or proxy in front of the API, or `TRUST_PROXY_HOPS`:
1. Make the same requests from one machine.
2. Compare the rate-limit key with `HMAC(RATE_LIMIT_SECRET, scope + public IP)`, using the copy kept in `~/huzali-prod.env`.
3. Repeat with forged headers.

A proxy in front of Railway, such as Cloudflare, adds a hop and needs this re-checked; Railway's `X-Real-IP` would then show that proxy. Each test spends that client's allowance for an hour.

**Admin requests:** the API accepts a Clerk session token only when:
- it verifies against the production keys,
- its issuer is `https://clerk.huzali.com`, and
- its authorized party is `https://admin.huzali.com`.

Then the Clerk user must be an active administrator in `huzali_db`.

**CORS:** only `https://www.huzali.academy` may call the public Academy endpoints. The bare `huzali.academy` redirects to `www`, so it isn't needed.

### 5.3 Scheduled maintenance (Railway service `huzali-maintenance`) **(deployed 2026-12-19; refund and dispute steps local only, not deployed)**
The same build as the API, started as a cron job: `dist/maintenance.js` (`api/scripts/maintenance.ts`, logic in `api/src/modules/maintenance/run.ts`).

**What each run does:**

| Step | With no Paystack key (now) | Writes |
|---|---|---|
| `paystackEvents`: retry stored Paystack webhooks | skipped | nothing |
| `paymentChecks`: re-check payments in progress with Paystack | skipped | nothing |
| `refundChecks`: re-check open refunds, and look up the last 7 days of refunds, with Paystack (read only) | skipped | `payment_refunds`; applies a processed refund once; opens reconciliation issues for staff |
| `disputeChecks`: the same for disputes and chargebacks | skipped | `payment_disputes`, reconciliation issues |
| `lapseUnpaid`: lapse applications whose payment window ended unpaid | runs; **never** lapses one with an unresolved payment attempt | `applications`, `fee_obligations`, an `application.lapsed` audit event |
| `pruneRateLimits`: delete rate-limit counters older than 24 h (approved 2026-12-20) | runs | deletes old `rate_limit_buckets` rows |
| `redactClosed`: redact closed applications past the retention period | does nothing until an administrator sets `dataRetention.closedApplicationMonths` | nothing |

Every step keeps its own transactions, row locks and idempotency, so repeating a run changes nothing twice.

**Safeguards:**
- **One run at a time.** The job takes a PostgreSQL session advisory lock (key `4812031501`) on its own **direct** connection and holds it for the whole run.
  - A second run finds the lock taken, logs `maintenance skipped: another run holds the lock`, and exits 0.
  - If a run dies, its connection closes and PostgreSQL releases the lock, so a crash never blocks later runs (tested with `SIGKILL`).
  - Railway's own overlap skip is documented but [reported unreliable](https://station.railway.com/questions/cron-job-run-overlaps-but-next-is-not-757fa4fd), so this lock is the real guard.
  - The job refuses a pooled (`-pooler`) URL, because a transaction-mode pooler can't hold a session lock.
- **Independent steps.** A failed step is logged and the others still run. The run then exits 1. If the lock's connection is lost, the remaining steps are skipped (`not_run`) and the run exits 1.
- **Time limits:**
  - each statement is limited to 2 minutes, so a blocked query fails its own step
  - an 8-minute watchdog (`MAINTENANCE_TIMEOUT_SECONDS`, default 480; leave it unset) logs `maintenance timed out` with the step name, closes connections within 5 s, and exits 1
  - a statement already running on the server when the watchdog fires may still finish; every step is idempotent, so that is safe
- **Logs.** JSON lines, all carrying the same run id (`run`, a random UUID):
  - `maintenance started` (with `startedAt`, and Railway's deployment id when set)
  - one line per step: `maintenance step done` (`count`, `durationMs`), `maintenance step skipped` (`reason`), `maintenance step failed` (`durationMs`, error code) or `maintenance step not run`
  - the summary, `maintenance complete` or `maintenance finished with failures` (`startedAt`, `finishedAt`, `durationMs`, `steps`)
  - `maintenance exiting` with the `exitCode` the process is about to return (0 success or skipped for overlap; 1 failure, timeout or bad configuration)
- **Database connections** are named `application_name = huzali-maintenance`, so a run shows up as such in `pg_stat_activity` (tested).
- **Log content.** The lines contain step names, counts and error codes (SQLSTATE, table and constraint names) only. Connection strings, query parameters, database error messages and details, email addresses and phone numbers are never logged (tested).
- **Configuration** (`loadMaintenanceConfig`):
  - Only `NODE_ENV` and `DATABASE_URL` are needed. No Clerk keys, no `RATE_LIMIT_SECRET` (pruning goes by age), no site addresses.
  - Paystack keys get exactly the API's rules (shared code). A test key in production still needs `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION=true`. `ACADEMY_URL` is **not** needed: the job gets a read-only Paystack client (verify a transaction, list and fetch refunds and disputes) and can't start a checkout or a refund.
  - The API's own production requirements are unchanged (tested).
- **Privileges.** It runs as `huzali_runtime` with the existing grants (migration 0008 gives the two new tables the same default grants, with no delete): its only delete is on `rate_limit_buckets`, one of the six allowed tables. No migration or grant change is needed. It uses 3 connections (the lock plus a pool of 2).

**Railway service settings:**

| Setting | Value |
|---|---|
| Service name | `huzali-maintenance`, in the production project and environment |
| Source | `avettics/huzali-academy`, branch `main` |
| Root Directory / Watch Paths | `/api` / `/api/**` |
| Build command | `npm run build` |
| Start command | `node --enable-source-maps dist/maintenance.js` |
| Cron Schedule | `0 * * * *` (hourly, UTC) **while payments are disabled**; `*/10 * * * *` once live payments are approved |
| Restart policy | **Never**: a failed run waits for its next slot |
| Healthcheck | none |
| Networking | no public or custom domain (remove any generated domain) |
| Replicas | 1, in the API's region |

**Variables (only these):**

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the runtime role's **direct** URL: `bash ~/huzali-railway-copy.sh MAINTENANCE_DATABASE_URL`. The helper builds it from the saved pooled URL, signs in once to confirm `huzali_runtime` on `huzali_db@br-jolly-pine-bhqtsc3g`, then copies it without displaying it. Add `--check` to verify without copying |

When live payments are approved, add `PAYSTACK_SECRET_KEY` and `PAYSTACK_MODE` to this service too (no `ACADEMY_URL`, no webhook secret: the job never receives webhooks).

**Deploy:**
1. In the production project, select New → GitHub Repo → `avettics/huzali-academy`, and rename the service `huzali-maintenance`.
2. Apply the settings above. Remove any generated domain, and set no healthcheck.
3. Add the two variables.
4. Deploy. A cron service doesn't run on deploy; it runs at the next scheduled slot.

**Verify after the first scheduled run:**
- The run in Railway shows Completed (exit 0).
- Its log starts with `maintenance started` and ends with `maintenance exiting` and `"exitCode":0`, all with one `run` id. The summary line before it looks like:

  ```
  {"level":"info","msg":"maintenance complete","run":"…","startedAt":"…","finishedAt":"…","durationMs":412,"steps":{"paystackEvents":"skipped","paymentChecks":"skipped","refundChecks":"skipped","disputeChecks":"skipped","lapseUnpaid":0,"pruneRateLimits":"done","redactClosed":0}}
  ```

- Runs take under a second, so a live watch of `pg_stat_activity` usually misses them. To confirm one from the database side, compare `pg_stat_user_tables.last_seq_scan` / `last_idx_scan` for `operational_settings`, `applications` and `rate_limit_buckets` with the run time (and `pg_postmaster_start_time()`, since the run wakes the compute). The exit status comes from Railway, never from database activity.

- In the database:
  - no new audit events
  - `rate_limit_buckets` rows older than 24 h are gone and newer ones remain
  - all other tables are unchanged
  - no advisory lock `4812031501` is held between runs
- The next run is also clean.

**Failure recovery:**

| Symptom | Meaning | Action |
|---|---|---|
| `maintenance not started: invalid configuration` | a variable is missing or wrong (the log names it) | fix the variable; the next slot runs |
| `maintenance failed` with `28P01` / `ECONNREFUSED` | sign-in or network failure | check `DATABASE_URL` (re-copy with the helper) and Neon status |
| `maintenance step failed` | one step failed (SQLSTATE in the log); the others ran | `42501` means a grant is missing: re-check the roles script; anything else, investigate before the next slot |
| `maintenance skipped: another run holds the lock` on every run | a run is stuck holding the lock | look for a long-running `huzali_runtime` session (`pg_stat_activity`); ending it releases the lock |
| `maintenance timed out` | a step blocked for 8 minutes (step named) | look for long-held row or table locks; the lock is already released |

Railway alerts: enable notifications for failed cron runs.

**Schedule transition:** when live payments are approved, change the Cron Schedule to `*/10 * * * *` and add the Paystack variables in the same change. Lapsing and payment re-checks then run every 10 minutes. The 8-minute watchdog keeps each run inside its slot.

**Cost (estimates):**
- **Railway:** about 5 s per run. Hourly, that's about 1 compute-hour a month, well under $0.05; every 10 minutes, about 6, under $0.10. Both fit inside the Hobby plan's included usage.
- **Neon:** each run wakes the database, which then stays up until its idle suspend (about 5 minutes by default). Hourly adds about 2–3 active hours a day. Every 10 minutes keeps it awake about half the time, roughly 90 CU-hours a month at 0.25 CU, so check the plan before switching.

---

## 6. Staging (isolated, for Paystack and end-to-end testing) **(plan; not yet created)**

Staging shares no data, credentials, payments or administrators with production. Paystack stays in **test mode**. The live merchant keys are never used here, and production keeps no Paystack key until live payments are approved (§7).

| Part | Where | Isolation from production | Cost (estimate) |
|---|---|---|---|
| Database | new Neon **project** `huzali-staging` (database `huzali_staging_db`, Frankfurt, PostgreSQL 18), with its own `huzali_migrator` / `huzali_runtime` roles | different project, endpoint and passwords; never seeded from production | $0 on the Free plan (compute suspends when idle; maintenance every 10 minutes keeps it awake about half the time during the test window) |
| API + maintenance | Railway environment `staging` in the existing project, created **empty** (not duplicated), deploying from git branch `staging` | separate variables; its own `*.up.railway.app` domain | about $1.50–2/month while it exists |
| Academy | Vercel `huzali-academy` preview of branch `staging`, behind Vercel Authentication | Preview-scoped variables; production stays without `NEXT_PUBLIC_API_URL` | $0 |
| Admin | Vercel `huzali-admin-side` preview of branch `staging`, same protection | Preview-scoped variables; development Clerk keys | $0 |
| Sign-in | Clerk **development** instance | separate users and keys from production Clerk | $0 |
| Payments | Paystack **test mode**, test secret key, test webhook URL pointing at staging | test and live modes are separate in Paystack | $0 (no real money) |

**Never "Duplicate" the production Railway environment.** Duplicating copies the production variables: the production `DATABASE_URL`, live Clerk key and rate-limit secret. A staging deploy would then run against production data. Create an **empty** environment and add both services by hand.

**Staging backups and recovery.** Staging holds only test data, so it needs no backup routine.
- **Neon's history window:** the Free plan keeps about 6 hours of point-in-time restore. It's enough to undo a mistake during a test session.
- **Full recovery:** rebuild from scratch. Create the database, run `db:migrate`, the roles script and the staging helpers, then re-create the test intake from the staging admin.
- **Never restore production into staging, or staging into production.**

### Before staging: rotations
- **R2, Clerk development secret key.** Staging will use it, so rotate first and put only the new key into staging. Then update `api/.env` and `admin/.env.local` locally.
- **R4, Paystack test secret key.** It was used throughout development; regenerate it in Paystack test mode so staging gets a fresh key. Then update `api/.env`.
- **Production Clerk: old secret key deleted** (R3 completion). Confirm in the Clerk dashboard that only the new key remains.
- **R1, R3 (new key), R5, R6:** done or not needed.

### Staging variables
**Railway `staging` → API service** (production-mode code, test-mode payments):

| Name | Value |
|---|---|
| `NODE_ENV` | `production` (same rules as production: https URLs, Clerk required) |
| `LOG_LEVEL` | `info` |
| `TRUST_PROXY_HOPS` | `2` (re-verify on staging: one key per client) |
| `DATABASE_URL` | staging **runtime** role, **pooled** URL, `sslmode=verify-full&channel_binding=require` |
| `DATABASE_POOL_MAX` | `10` |
| `CLERK_SECRET_KEY` / `CLERK_PUBLISHABLE_KEY` | Clerk **development** `sk_test_…` / `pk_test_…` (after R2) |
| `RATE_LIMIT_SECRET` | new random value for staging only (`openssl rand -hex 32`), never the production one |
| `ACADEMY_URL` | `https://huzali-academy-git-staging-<scope>.vercel.app` (exact branch URL from Vercel) |
| `ADMIN_URL` | `https://huzali-admin-side-git-staging-<scope>.vercel.app` |
| `API_URL` | `https://<staging API>.up.railway.app` |
| `PAYSTACK_SECRET_KEY` | Paystack **test** secret key `sk_test_…` (after R4) |
| `PAYSTACK_MODE` | `test` |
| `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION` | `true` (staging only) |
| unset | `PAYSTACK_WEBHOOK_SECRET`, `PAYSTACK_API_URL`, `PAYSTACK_CHECKOUT_HOSTS`, `API_DOCS`, `HOST`, `PORT` |

**Railway `staging` → `huzali-maintenance`:** settings as in §5.3, but with Cron `*/10 * * * *` during the test window, because late-payment recovery is part of the tests.

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | staging runtime role, **direct** URL |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_MODE`, `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION` | same as the staging API |

No `ACADEMY_URL`: the job's Paystack access is read-only (verification and reconciliation) and never needs the checkout return address.

**Vercel → Preview environment, scoped to branch `staging` only:**
- Academy: `NEXT_PUBLIC_API_URL=https://<staging API>.up.railway.app`
- Admin:
  - `NEXT_PUBLIC_API_URL` (as above)
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (development `pk_test_…`)
  - `CLERK_SECRET_KEY` (development `sk_test_…`)
  - `NEXT_PUBLIC_SITE_URL` (the admin branch URL)
- Production-scoped variables stay untouched.
- **Clerk on the admin preview:**
  - Keyless mode is disabled in code (`NEXT_PUBLIC_CLERK_KEYLESS_DISABLED`), so missing keys show "sign-in isn't available" instead of creating a temporary Clerk app.
  - Sign-in and sign-up are path-routed at `/sign-in` and `/sign-up`.
  - The CSP takes the Clerk frontend host from the publishable key at build time, so the preview allows the development host automatically.
  - Production keys are refused only on a localhost site URL.
- **Academy preview:** the CSP `connect-src` adds `NEXT_PUBLIC_API_URL` at build time, so the staging API is allowed only on the staging build.

**Paystack (test mode only):** Settings → API Keys & Webhooks → **Test** Webhook URL = `https://<staging API>.up.railway.app/v1/webhooks/paystack`. Leave the **Live** webhook URL empty, or production's (production answers 404 without a key). Never point it at staging.

### Rules that keep staging working without weakening anything
- **Branch URLs.** Always open the previews by their **branch URLs**. The staging API allows exactly those as CORS origins and as the Clerk authorized party; a per-deployment URL is refused, by design.
- **Clerk.** Development keys on `*.vercel.app` previews are Clerk's documented approach.
- **Vercel protection stays on.** Testers sign in to Vercel once. Paystack returns the tester's own browser to the Academy preview, so protection doesn't block it.
- **Webhooks.** They go to the staging API's Railway domain, which isn't behind Vercel, and are accepted only with a valid Paystack signature.
- **Administrator.** The staging administrator is a separate identity in the **development** Clerk instance, never the production account. `huzalibeauty+staging@gmail.com` works with **email and password** sign-up. Checked 2026-12-19:
  - both Clerk instances leave the instance-wide "Block email subaddresses" restriction **off**
  - both instances **block** plus-addressed emails for **Google** sign-in
  - so the staging admin must not use "Continue with Google". To use Google in staging, use a separate real mailbox without `+`
- **Applicants.** Test people using `+test` email aliases with email codes; no real applicant data and no production copy.
- **Cross-environment isolation:**
  - **Tokens:** each API accepts only tokens signed by its own Clerk instance (issuer and signing keys come from its publishable key), with its own admin site as the authorized party. Each API also reads administrators only from its own database.
  - **Verified 2026-12-19:** a genuine development-instance session token gets 401 from the production `/v1/admin/me` and `/v1/admin/overview`.
  - **Still to verify on staging:** a production session token must get 401 from the staging API.

### Set-up order (each resource needs approval)
1. **Rotations:** R2 and R4 above; confirm the old production Clerk key is deleted.
2. **Neon:**
   - create project `huzali-staging` with database `huzali_staging_db` (PostgreSQL 18, Frankfurt), and note its branch id
   - run 4.2 to migrate and 4.3 for roles and passwords, using the staging helpers (`~/huzali-staging.env`, target guard `huzali_staging_db@<staging branch>`)
   - verify as in 4.4 and 4.5 (least-privilege tests)
3. **Git:** the `staging` branch already tracks `main`; keep it in sync before each test round.
4. **Railway:**
   - New Environment → **Empty** → `staging`
   - add the API service (§5.1 settings, branch `staging`), generate its Railway domain, set the variables above, and deploy
   - add `huzali-maintenance` with the §5.3 settings (branch `staging`, Cron `*/10`), and deploy
5. **Verify the staging API:**
   - `/ready` 200, and intakes `[]`
   - CORS allows only the Academy branch URL
   - the rate-limit key test from §5.2
   - unsigned webhook → 401
6. **Vercel:** add the branch-scoped Preview variables, then redeploy both `staging` previews.
7. **Paystack:** set the test webhook URL.
8. **Administrator:** invite `huzalibeauty+staging@gmail.com` with the staging invite helper (development Clerk, no `--production`). Sign up on the admin branch URL.
9. **Test setup from the staging admin:**
   - a test edition, location, programme and intake with a small registration fee (e.g. KES 100)
   - privacy notice settings
   - publish the intake
10. **Run the test plan below and record the results.**

### Test plan (staging, Paystack test mode): 50 cases
Test cards are from [Paystack's test payments page](https://paystack.com/docs/payments/test-payments/). Expiry: any future date. M-Pesa here is Paystack's **simulation**, not real M-Pesa.

| # | Case | How | Expected |
|---|---|---|---|
| 1 | Card, no validation | 4084 0840 8408 4081 / CVV 408 | fee Paid; one payment and one allocation; webhook stored and processed; `payment.*` audit events |
| 2 | Card with PIN | 5078 5078 5078 5078 12 / 081 / PIN 1111 | as case 1 |
| 3 | Card with PIN + OTP | 5060 6666 6666 6666 666 / 123 / PIN 1234 / OTP 123456 | as case 1 |
| 4 | Bank authentication | 5192 6027 2058 4796 / 123 | as case 1 |
| 5 | Declined | 4084 0800 0000 5408 / 001 | stays unpaid; "Return to payment page" offered; nothing recorded as paid |
| 6 | Insufficient funds | 4084 0800 0067 0037 / 787 | as case 5 |
| 7 | Token not generated | 5078 5078 5078 5078 53 / 082 / PIN 0000 | as case 5 |
| 8 | Simulated M-Pesa | +254 710 000 000 | the page doesn't state an outcome: record what happens. A success must be recorded once as mobile money; anything else stays unpaid |
| 9 | Abandoned checkout | open checkout, close it, wait more than 30 min, check again | "Return to payment page" opens a **new** checkout |
| 10 | Late payment | abandon checkout A, start B, then pay on **A** | late payment recorded (webhook, or the maintenance job within 10 min); fee settled once |
| 11 | Duplicate payment | pay both A and B | second payment recorded but not allocated; "duplicate success" reconciliation issue for staff |
| 12 | Missed webhook | temporarily clear the test webhook URL, pay, restore it | the maintenance job's payment check records it within 10 min |
| 13 | Webhook resend | resend a delivered event from Paystack | 200; nothing changes (idempotent) |
| 14 | Unsigned or forged webhook | `curl -X POST …/v1/webhooks/paystack -d '{}'`, and one with a wrong `x-paystack-signature` | 401; nothing stored as processed |
| 15 | Checkout paused | admin → Settings → `payments.checkoutPaused` on | payment start refused (503); turning it off restores it |
| 16 | Channels | `payments.checkoutChannels` limited to card | checkout offers card only |
| 17 | Rate limit | 11 payment starts from one client within an hour | the 11th returns 429 |
| 18 | Lapse | set a short `applications.paymentWindowHours`, leave an application unpaid | lapsed by the maintenance job; never lapsed while a checkout is unresolved |
| 19 | Acceptance gate | accept unpaid, then paid | refused until paid (or waived), then allowed |
| 20 | Enrolment | enrol accepted and paid, then into a full class | enrolled; full class refused |
| 21 | Refund webhook subscription | before cases 34–40, confirm the test webhook URL receives `refund.*` and `charge.dispute.*` events (they arrive at the same URL as `charge.success`) | events stored in `payment_provider_events` |
| 22 | Logs and audit | review Railway logs and the admin audit log | no card data, no secret keys, no applicant details in logs; every money change audited |
| 23 | Isolation | throughout | production `https://api.huzali.com/v1/webhooks/paystack` still 404; production tables unchanged; no staging admin in production |

| 24 | Paid after close | let an application lapse (case 18) with checkout A still open, then pay on A | money recorded and kept, **not** allocated; "paid after close" issue for staff; application stays lapsed |
| 25 | One checkout per fee | press Pay twice quickly, or in two tabs | one open checkout (the same link is reused); never two open attempts for one fee |
| 26 | Applicant link | call payment start or check with a missing, wrong or expired applicant link | 401; nothing revealed about any application |
| 27 | Unknown reference | send a correctly signed test webhook (HMAC-SHA512 with the test secret) for a reference staging never created | 200; stored; verification finds no matching attempt; nothing recorded or allocated |
| 28 | Staff re-check | admin → payment attempt → Check with Paystack | status refreshed from Paystack; no duplicate payment |
| 29 | Resolve an issue | resolve the case 11 / 24 issues with the outcome "Acknowledged" and a note | issue resolved; outcome and note audited; money records unchanged |
| 30 | Waiver | waive an unpaid registration fee (`academy.fees.manage`) | fee waived; acceptance then allowed; audited |
| 31 | Staff reversal | reverse a confirmed test payment (`academy.payments.manage`) | allocation removed, balance owed again, audited; a second reversal is refused |
| 32 | Permissions | as a second staging admin **without** `academy.payments.manage` / `academy.fees.manage` | payment attempts, issues, re-check, reversal and waiver all refused (403); with only `academy.applications.read`, no money actions |
| 33 | Balance | after each case, open the application balance | owed, paid, refunded and waived totals match the payments and allocations |
| 34 | Full refund | pay with a success card, then refund the full amount in the Paystack test dashboard | refund recorded pending → processed; payment becomes Refunded; allocation reversed (kept); fee owed again; "Refunded" issue for staff; applicant sees the fee under review and can't pay again until staff resolve it; application status unchanged; admin shows paid, refunded, still counts (0) and the hold |
| 35 | Partial refund | refund part of a payment | payment stays confirmed; the refund comes off that payment's own allocation (a smaller allocation replaces it, the old one kept reversed); the fee is owed for the refunded part only; issue for staff; a second partial refund that would exceed the payment is not applied ("Refund doesn't match") |
| 36 | Failed refund | pay with 4084 0800 0067 1803 / 180, then refund | refund recorded as failed; money still counted as paid; "Refund failed" issue |
| 37 | Refund needs attention | pay with 4084 0800 0067 1902 / 190, then refund | refund recorded as needs-attention, nothing applied; issue for staff; later Paystack outcome picked up by webhook or `refundChecks` |
| 38 | Missed refund webhook | clear the webhook URL, refund, restore it | `refundChecks` records the refund within 10 min |
| 39 | Dispute | raise a dispute on a test payment if the test dashboard allows it, then accept or decline it | dispute recorded; "Dispute opened" then "Dispute resolved" issues; application and enrolment unchanged |
| 40 | Staff refund check | admin → application → Payments, refunds and disputes → Check with Paystack | refunds and disputes refreshed from Paystack; nothing applied twice; audited |
| 41 | Reopen payment | resolve case 34's issue with "Reopen payment", then pay again as the applicant | the applicant can pay; new payment window shown (resolution + `applications.paymentWindowHours`); paid once; outcome audited |
| 42 | Refer to admissions | after another full refund, resolve with "Refer to admissions"; run maintenance past the original window | the applicant can't pay; the application is not lapsed; admin shows "Referred to admissions" |
| 43 | Reversal after a partial refund | after case 35, reverse the payment (case 31) | the reversal audit shows the amount, the refunded part and only the remainder reversed; the fee is owed once in full; a refund completing afterwards changes no balance |
| 44 | Outcome checks | try "Nothing is owed" while the fee is owed, and "Payment reversed" on a dispute before reversing | both refused with an explanation; nothing changes |
| 45 | Reopen after referral | refer a refunded application to admissions, then admin → application → Reopen payment, with a reason | applicant can pay in a new window; application status unchanged; audited; a second reopen is refused |
| 46 | Reopen refused | reopen while a refund issue is open, the fee is waived, or the application is withdrawn | refused with an explanation; nothing recorded |
| 47 | Allocate unallocated money | pay twice, accept, then Allocate the second payment to tuition with a reason | fee paid down by the amount; earlier allocation kept (reversed) and replaced; audited; fee settled when fully paid |
| 48 | Allocation limits | allocate more than the fee owes or the payment holds; another application's fee; a refunded payment; during a pending refund or open dispute | each refused; balances unchanged |
| 49 | Lost dispute without a refund record | dispute resolved as accepted, no refund recorded; try "Acknowledged" | refused (refund missing); maintenance rechecks every 10 minutes; once the refund is recorded it is applied once and acknowledging works; or staff reverse the payment |
| 50 | Overlap | staff reversal, then the dispute's refund arrives | recorded; no balance change; nothing counted twice |

M-Pesa refunds: record whether the test dashboard offers a refund for a simulated M-Pesa payment. If not, M-Pesa refunds stay untested.

**Not reproducible with Paystack's hosted test checkout:** amount, currency and mode mismatches. The amount is fixed by our server and the mode by the key. These are covered by the automated suites:
- `tests/integration/online-payments.test.ts` (mocked Paystack)
- the integrity triggers that make payments immutable and stop over-allocation (`tests/integration/integrity.test.ts`)
- the runtime role's inability to delete or rewrite financial records (`tests/postgres/runtime-role.test.ts`)

**Refunds are started only in Paystack's dashboard.** The system records them (webhooks, `refundChecks`, the staff check button) but never starts a refund. Accepted applications and enrolled students are never changed by a refund or dispute: staff resolve each issue with an outcome (reopen payment, nothing owed, refer to admissions; for a lost dispute, payment reversed). A dispute changes no balance by itself; money returned through it arrives as a refund. Refund and dispute handling needs migration 0008.

Pass criteria:
- every case behaves as expected
- every payment reconciles with Paystack's test dashboard: same reference, amount and status

Record the results before any live-payment approval.

### Removing staging after testing
Nothing here touches production: different Neon project, Railway environment, git branch and Vercel scope.

1. **Paystack (test mode):** clear the webhook URL, or point it at nothing, so no events go anywhere.
2. **Railway:** delete the `staging` environment only. Check the name in the environment switcher first, never `production`. Its usage stops.
3. **Vercel:**
   - in both projects, remove the Preview variables scoped to branch `staging`
   - delete the `staging` preview deployments if you want them gone (production deployments are separate)
4. **Neon:** delete the `huzali-staging` project. Check the project name in the confirmation dialog.
5. **Git:** `git push origin --delete staging`, then locally `git branch -d staging`.
6. **Clerk development instance:** delete the staging test users if you like. It holds only development users.
7. **Verify production is unaffected:** `https://api.huzali.com/ready` answers 200, and `admin.huzali.com` sign-in works.

---

## 7. Paystack production
- **Until live approval:** production has **no** Paystack key, so payments are off. All test-mode work happens in staging, and the test-mode webhook URL points at staging, so staging transactions can never reach production. Even a misdirected event is harmless there: production verifies every event with Paystack and ignores references it didn't create.
- **Live mode is a separate, approved step:**
  - live key with `PAYSTACK_MODE=live`
  - remove the allow flag
  - live webhook URL `https://api.huzali.com/v1/webhooks/paystack` in Paystack's **live** settings
- **Operational switches** (admin → Settings, no redeploy):
  - `payments.checkoutPaused`
  - `payments.checkoutChannels`

## 7a. Google sign-in for the production admin (Clerk)
Production Google sign-in needs Huzali's own Google OAuth client. Clerk's shared development credentials only work in development.

1. **Clerk (production instance):** SSO connections → Add connection → For all users → Google. Turn on "Enable for sign-up and sign-in" and "Use custom credentials", and copy the **Authorized Redirect URI** Clerk shows.
2. **Google Cloud Console:**
   - create or choose a project
   - configure the OAuth consent screen (app name Huzali, support email, logo); user type External
   - APIs & Services → Credentials → Create Credentials → OAuth client ID → **Web application**
   - **Authorized JavaScript origins:** `https://admin.huzali.com`
   - **Authorized redirect URIs:** the value copied from Clerk
   - Create, then copy the Client ID and Client Secret.
3. **Back in Clerk:** paste the Client ID and Client Secret and save. The secret goes nowhere else.
4. **Publishing:** in Google Auth Platform → Audience, set the status to **In production**. Google may verify the app name, logo and scopes. While "Testing", only listed test users can sign in.
5. **Test:**
   - an **invited** administrator signs in with Google at `https://admin.huzali.com/sign-in` and reaches the dashboard
   - a Google account **without** an invitation must not get in (Invite-only sign-up), and must never get past the API's administrator check either
   - check Clerk's logs for failures

Clerk blocks Google addresses containing `+` by default. The API decides admin access separately, so a Google sign-in alone never grants anything.

## 8. Credential rotation checklist
Rotate each credential in this order:
1. Create the new credential.
2. Update every place it's used.
3. Redeploy.
4. Verify.
5. Revoke the old one.

Never paste values into chat. Generate random values with `openssl rand -base64 32` straight into the destination.

| # | Credential | Why | Where to rotate | Update | Verify |
|---|---|---|---|---|---|
| R1 | Neon **development** `neondb_owner` password | previously exposed; also the containment step | Neon dev project → Roles → reset | `bash ~/huzali-dev-db-rotate.sh` (hidden prompt; verifies sign-in before rewriting `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `TEST_DATABASE_URL` in `api/.env`, then ends old sessions) | local `/ready` 200; live API no longer serves dev data |
| R2 | Clerk **development** secret key | routine rotation requested; held in local env files | Clerk dev instance → API keys → new secret key, then delete the old | `bash ~/huzali-dev-rotate-key.sh clerk` (hidden prompt; checks the key is a development-instance key, then updates `CLERK_SECRET_KEY` in `api/.env` and `admin/.env.local`; publishable key unchanged); later the staging Railway API and admin preview | local admin sign-in |
| R3 | Clerk **production** secret key | a production secret was pasted into a local file | Clerk production → API keys → new secret key, then delete the old | Vercel `huzali-admin-side` `CLERK_SECRET_KEY`; Railway API `CLERK_SECRET_KEY` (the maintenance service has no Clerk key); redeploy both | `admin.huzali.com` sign-in; API `/v1/admin/me` works when signed in |
| R4 | Paystack **test** secret key | used throughout testing | Paystack (test mode) → Settings → API Keys & Webhooks → regenerate | `bash ~/huzali-dev-rotate-key.sh paystack` (hidden prompt; checks the key works in test mode, then updates `api/.env`); later the staging API and maintenance services. Production stays without a key | a test checkout starts; webhook signature accepted (it's keyed by the secret) |
| R5 | `RATE_LIMIT_SECRET` (production) | must differ from development | `bash ~/huzali-railway-copy.sh RATE_LIMIT_SECRET` (generates it and keeps a copy in `~/huzali-prod.env` for verification) | Railway API only (maintenance doesn't use it) | API starts; `/ready` 200 |
| R6 | Production database role passwords | set once in 4.3 | delete the role's line from `~/huzali-prod.env`, rerun `~/huzali-prod-roles.sh` (plaintext `ALTER ROLE` over TLS; `\password` is rejected by Neon) | Railway `DATABASE_URL` | `/ready` 200 |

Development and e2e Clerk test-account passwords (`admin/.env.e2e.local`) are development-only. Rotate them if they're ever shared.

## 9. Backups and monitoring
- **Neon history window:** defaults to 6 hours on Free and 1 day on paid plans; up to 7 days on Launch. Choose it for `huzali-production`, and rehearse a restore to a new branch before launch.
- **Uptime checks:** `https://api.huzali.com/health` and `/ready`.
- **Railway alerts:** failed deploys and failed cron runs.
- **Daily:** review open reconciliation issues in admin → Payments.

## 10. Launch (later, separately approved)
1. Complete the staging test plan.
2. Switch Paystack to live (section 7).
3. Set the Academy's Production `NEXT_PUBLIC_API_URL=https://api.huzali.com` and redeploy.
4. Check the forms, the privacy notice and one real low-value payment.

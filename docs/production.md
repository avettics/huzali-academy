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

### 5.3 Scheduled maintenance (Railway service `huzali-maintenance`) **(tested; not yet deployed)**
The same build as the API, started as a cron job: `dist/maintenance.js` (`api/scripts/maintenance.ts`, logic in `api/src/modules/maintenance/run.ts`).

**What each run does:**

| Step | With no Paystack key (now) | Writes |
|---|---|---|
| `paystackEvents`: retry stored Paystack webhooks | skipped | nothing |
| `paymentChecks`: re-check payments in progress with Paystack | skipped | nothing |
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
- **Logs.** One JSON line per run, plus one per failed step. They contain step names, counts and error codes (SQLSTATE, table and constraint names) only. Connection strings, query parameters, database error messages and details, email addresses and phone numbers are never logged (tested).
- **Configuration** (`loadMaintenanceConfig`):
  - Only `NODE_ENV` and `DATABASE_URL` are needed. No Clerk keys, no `RATE_LIMIT_SECRET` (pruning goes by age), no site addresses.
  - Paystack keys get exactly the API's rules (shared code). A test key in production still needs `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION=true`, and `ACADEMY_URL` (https) becomes required once a key is set.
  - The API's own production requirements are unchanged (tested).
- **Privileges.** It runs as `huzali_runtime` with the existing grants: its only delete is on `rate_limit_buckets`, one of the six allowed tables. No migration or grant change is needed. It uses 3 connections (the lock plus a pool of 2).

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

When live payments are approved, add the API's Paystack variables (`PAYSTACK_SECRET_KEY`, `PAYSTACK_MODE`, and `PAYSTACK_WEBHOOK_SECRET` if used) plus `ACADEMY_URL=https://www.huzali.academy` to this service too.

**Deploy:**
1. In the production project, select New → GitHub Repo → `avettics/huzali-academy`, and rename the service `huzali-maintenance`.
2. Apply the settings above. Remove any generated domain, and set no healthcheck.
3. Add the two variables.
4. Deploy. A cron service doesn't run on deploy; it runs at the next scheduled slot.

**Verify after the first scheduled run:**
- The run in Railway shows Completed (exit 0).
- Its log is a single line:

  ```
  {"level":"info","msg":"maintenance complete","steps":{"paystackEvents":"skipped","paymentChecks":"skipped","lapseUnpaid":0,"pruneRateLimits":"done","redactClosed":0}}
  ```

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

## 6. Staging (isolated, for Paystack and end-to-end testing)

No production resource is involved. Paystack stays in test mode.

| Part | Where | Cost |
|---|---|---|
| Database | new Neon project `huzali-staging`, Frankfurt (Free plan allows 100 projects) | none on Free |
| API + cron | Railway environment `staging` in the same project (New Environment → Duplicate), deploying from branch `staging` | usage only, see below |
| Academy | Vercel preview of branch `staging`, protected by Vercel Authentication (Standard Protection covers every non-production URL; default for new projects) | none |
| Admin | Vercel preview of branch `staging` (same protection) | none |
| Sign-in | Clerk **development** instance (existing) | none |

**Railway cost:** Hobby is $5/month and includes $5 of usage. Usage is billed per second: memory at $0.00000386 per GB-second, CPU at $0.00000772 per vCPU-second. A mostly idle Node API using about 0.15 GB is roughly $1.50/month in memory, plus little CPU. The cron service bills only while it runs (seconds per run). This is an estimate from the published rates; Railway's Usage page shows the real figure. Delete the `staging` environment after testing to stop its usage.

**Staging variables:**
- **API:** as in 5.2, except:
  - `DATABASE_URL`: the staging runtime role
  - Clerk **development** keys
  - `ACADEMY_URL`: the Academy preview's branch URL (`https://huzali-academy-git-staging-<scope>.vercel.app`, as shown in Vercel)
  - `ADMIN_URL`: the admin preview's branch URL
  - `API_URL`: the staging Railway domain
  - the Paystack test key, plus `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION=true`
- **Vercel Preview variables, scoped to branch `staging`:**
  - Academy: `NEXT_PUBLIC_API_URL`
  - Admin: `NEXT_PUBLIC_API_URL`, the Clerk development keys, `NEXT_PUBLIC_SITE_URL`

  Production variables stay untouched.
- **Paystack test-mode webhook URL:** `https://<staging API domain>/v1/webhooks/paystack` for the test window. Paystack has one webhook URL per mode. Live mode is separate and untouched.

**Rules that keep staging working without weakening anything:**
- **Branch URLs:** always open the previews by their **branch URLs**:
  - `https://huzali-academy-git-staging-<scope>.vercel.app`
  - `https://huzali-admin-side-git-staging-<scope>.vercel.app` (exact names as Vercel shows them)

  The staging API allows exactly these as CORS origins and as the Clerk authorized party. A per-deployment URL is refused, by design.
- **Sign-in:** Clerk development keys on `*.vercel.app` previews are Clerk's documented approach. Production keys don't work on preview domains, and the admin allows development keys anywhere except that it refuses production keys on localhost.
- **Vercel protection stays on:** testers sign in to Vercel once, and the browser then reaches both previews. Paystack returns the tester's own browser to the Academy preview, so the protection doesn't block it.
- **Webhooks:** they go to the staging API's public Railway domain, which isn't behind Vercel. They're still accepted only with a valid Paystack signature.

**Set-up order:**
1. Create the Neon `huzali-staging` project and run 4.2–4.4 against it.
2. Create the `staging` git branch from `main` and push it.
3. Create the Railway `staging` environment, set its variables, and deploy.
4. Set the Vercel preview variables, then redeploy both previews.
5. Invite the staging administrator with `admin:invite-first`, using the staging URLs and development Clerk keys, without `--production`.
6. Publish a test intake with a test fee from the staging admin.

### Test plan (staging, Paystack test mode)
| Case | How | Expected |
|---|---|---|
| Successful card | 4084 0840 8408 4081 / 408 / any future date | Fee Paid; payment recorded once; webhook event stored and processed |
| Declined | 4084 0800 0000 5408 / 001 | stays unpaid, "Return to payment page" offered |
| Insufficient funds | 4084 0800 0067 0037 / 787 | as declined |
| Simulated M-Pesa | +254 710 000 000 | recorded as mobile money (Paystack's simulation, not real M-Pesa) |
| Abandoned | open checkout, close it, wait more than 30 minutes, check again | "Return to payment page" opens a **new** checkout |
| Delayed or late | abandon one checkout, start a second, then pay on the **first** link | the late payment is recorded (by webhook or the 10-minute job); the fee is settled once |
| Duplicate | pay both the first and second checkout | second payment recorded, not allocated; reconciliation issue "duplicate success" for staff |
| Webhook delivery | any success | Railway logs show `POST /v1/webhooks/paystack` 200; Paystack's resend changes nothing |
| Unsigned webhook | `curl -X POST …/v1/webhooks/paystack -d '{}'` | 401 |
| Acceptance | accept unpaid, then paid | refused until paid or waived, then allowed |
| Enrolment | enrol accepted and paid, into a full class | enrolled; full class refused |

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
| R2 | Clerk **development** secret key | routine rotation requested; held in local env files | Clerk dev instance → API keys → new secret key, then delete the old | `api/.env` `CLERK_SECRET_KEY`, `admin/.env.local` `CLERK_SECRET_KEY` (publishable key unchanged) | local admin sign-in |
| R3 | Clerk **production** secret key | a production secret was pasted into a local file | Clerk production → API keys → new secret key, then delete the old | Vercel `huzali-admin-side` `CLERK_SECRET_KEY`; Railway API `CLERK_SECRET_KEY` (the maintenance service has no Clerk key); redeploy both | `admin.huzali.com` sign-in; API `/v1/admin/me` works when signed in |
| R4 | Paystack **test** secret key | used throughout testing | Paystack (test mode) → Settings → API Keys & Webhooks → regenerate | `api/.env`; Railway staging (and production while in test mode) | a test checkout starts; webhook signature accepted (it's keyed by the secret) |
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

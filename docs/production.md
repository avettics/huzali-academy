# Production configuration

What each part of Huzali needs in production. Secrets (keys, passwords,
connection strings) go only into each platform's variable settings, never
into this repository, a chat, a screenshot or a log.

| Name | Serves | Platform |
|---|---|---|
| `huzali.academy` → `www.huzali.academy` | Academy website | Vercel project `huzali-academy` |
| `admin.huzali.com` | Admin | Vercel project `huzali-admin-side` |
| `api.huzali.com` | API (Fastify) | Railway |
| `clerk.huzali.com` (and Clerk's other records) | Clerk production instance | Clerk |
| `huzali.com` | Reserved for the Beauty World website | not yet |

The three applications deploy independently from one repository
(`avettics/huzali-academy`, branch `main`). Each one builds only its own folder.

## 1. Academy website (Vercel `huzali-academy`)

- **Root Directory:** `academy`.
- **Skip unrelated builds:** enable "skip deployments when there are no changes to the root directory", so API or admin commits don't rebuild the site.
- **`NEXT_PUBLIC_API_URL`:**
  - Leave it **unset** until admissions launch is approved. While unset, admissions, the application and enquiry forms, and the privacy notice stay off: visitors see the general admissions text and the contact email, and `/apply` redirects to `/admissions`.
  - On launch, set it to `https://api.huzali.com` and redeploy. The value is built into the site, so a redeploy is required.
- **Headers:** security headers and the Content-Security-Policy come from `academy/next.config.ts`. The browser may contact only the site itself and the API.

## 2. Admin (Vercel `huzali-admin-side`)

- **Root Directory:** `admin`. Enable "skip unchanged root directory" as above.
- **Variables:**

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://admin.huzali.com` |
| `NEXT_PUBLIC_API_URL` | `https://api.huzali.com` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk production `pk_live_…` (frontend API `clerk.huzali.com`) |
| `CLERK_SECRET_KEY` | Clerk production `sk_live_…` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `/sign-in` / `/sign-up` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` / `…SIGN_UP_FALLBACK_REDIRECT_URL` | `/` |
| `NEXT_PUBLIC_CLERK_KEYLESS_DISABLED` | `true` |

- **CSP:** the Clerk host in the Content-Security-Policy is read from the publishable key at build time, so redeploy after changing keys.

## 3. API on Railway

### Service settings

| Setting | Value |
|---|---|
| Source | GitHub `avettics/huzali-academy`, branch `main` |
| Root Directory | `/api` |
| Watch Paths | `/api/**` (only API changes redeploy it) |
| Build command | `npm run build` (esbuild bundles `dist/server.js` and `dist/maintenance.js`) |
| Start command | `npm start` (`node --enable-source-maps dist/server.js`) |
| Port | Railway injects `PORT`; the server listens on it. Don't set `PORT` yourself. |
| Host | Leave `HOST` unset; it defaults to `0.0.0.0` |
| Healthcheck path | `/ready` (answers 200 only when the database is reachable, so a deploy with a broken database never goes live) |
| Node | Node 22.12 or later (`engines` in `api/package.json`); check the build log |
| Custom domain | `api.huzali.com` (Railway's CNAME and TXT verification record are both required) |

Railway checks health only while deploying. Monitor `/health` and `/ready` externally afterwards (section 8).

Migrations are not run on deploy. They are a separate, deliberate step (section 4).

### Variables and the start-up validation rules

The server validates these at start-up and refuses to start with a message that names the variable, never its value.

| Name | Production value / rule |
|---|---|
| `NODE_ENV` | `production` (turns on the production checks below) |
| `LOG_LEVEL` | `info` |
| `TRUST_PROXY_HOPS` | `1` (Railway's edge proxy, so rate limits see the real client) |
| `DATABASE_URL` | **Required.** The production database's **pooled** URL, as `huzali_runtime` |
| `DATABASE_POOL_MAX` | Optional, 1–100, default 10. Keep the total across services under the runtime role's 40-connection limit |
| `CLERK_SECRET_KEY` | **Required in production.** `sk_live_…` |
| `CLERK_PUBLISHABLE_KEY` | **Required in production.** `pk_live_…`. Session tokens must be issued by `https://clerk.huzali.com`, which is derived from this key |
| `CLERK_JWT_KEY` | Optional PEM public key from Clerk; verifies tokens without a network call |
| `RATE_LIMIT_SECRET` | **Required, 32+ characters.** New for production; never the development value |
| `ACADEMY_URL` | **Must be https.** `https://www.huzali.academy`. This is the only origin allowed to call the public Academy endpoints (CORS), and Paystack returns applicants to `ACADEMY_URL/apply/application` |
| `ADMIN_URL` | **Must be https.** `https://admin.huzali.com`. The only origin allowed for `/v1/admin`, and the only authorized party accepted in Clerk session tokens |
| `API_URL` | **Must be https.** `https://api.huzali.com` |
| `API_DOCS` | Leave unset (interactive docs are off in production) |
| `PAYSTACK_SECRET_KEY` | Optional. Unset means online payment is off |
| `PAYSTACK_MODE` | `test` or `live`, default `test`. Must match the key's mode: transactions verified in the other mode are never accepted |
| `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION` | `true` only while testing with a test key. Production with a key in test mode refuses to start without it. Remove it when going live |
| `PAYSTACK_WEBHOOK_SECRET` | Optional. When set, webhooks must use Paystack's timestamped `paystack-signature`; otherwise `x-paystack-signature` (HMAC-SHA512 keyed by the secret key) is checked |
| `PAYSTACK_API_URL` | Leave unset (`https://api.paystack.co`; must be https) |
| `PAYSTACK_CHECKOUT_HOSTS` | Leave unset (`checkout.paystack.com`) |

Not used by the running server: `DATABASE_URL_UNPOOLED` (migrations only, section 4) and the `TEST_*` variables (tests only).

### Clerk verification and CORS

- **Admin requests:** they carry a Clerk session token. The API accepts it only if:
  - Clerk's keys verify it (`CLERK_JWT_KEY` or the secret key),
  - the issuer is `https://clerk.huzali.com`, and
  - the authorized party is `https://admin.huzali.com`.
- **Then the administrator check:** the Clerk user must also be an active Huzali administrator in the database.
- **CORS:**
  - `/v1/public/academy/*` accepts only `ACADEMY_URL`.
  - `/v1/admin/*` accepts only `ADMIN_URL`.
  - Nothing else accepts browser origins. Webhooks are server-to-server.

## 4. Neon production database

- **Isolation:** production must be its own Neon project, or at minimum a branch created **without** development data. The API must never point at the development database (`huzali_academy_db` on branch `br-wild-truth-bgomghjc`).
- **Roles:**
  - **What:** `api/docs/database/least-privilege-roles.sql` creates them.
    - `huzali_migrator` owns the schema and runs migrations over the direct URL.
    - `huzali_runtime` is what the API connects as, over the pooled URL. It can't change the schema, rewrite the audit log, or delete outside six named tables.
  - **How:** run the script once as the owner role, then set each role's password with `\password` so it never appears in a log.
- **Migrations** (`api/scripts/migrate.ts`, `npm run db:migrate`):
  - **Dry run first:** `npm run db:migrate` shows the target database and branch, plus the pending migrations.
  - **Apply:** `npm run db:migrate -- --apply --confirm <database>@<neon-branch-id>`. It applies only when `--confirm` matches what the server reports, and stops if any applied migration differs from the files.
  - **Credential:** run it from a trusted machine, with the production `DATABASE_URL_UNPOOLED` (migrator) supplied in the environment for that one command only. A value already in the environment takes precedence over the local `.env`. Don't leave it in shell history.
  - **Order:** apply before deploying API code that needs the new schema.
- **First administrator** (`npm run admin:invite-first`):

  ```
  npm run admin:invite-first -- --email <owner> --name "<full name>" \
    --confirm-database <database> --production
  ```

  - **Environment:** run it with the production `DATABASE_URL` and production Clerk keys in the environment.
  - **Safeguards:** it refuses to run once any administrator exists. Production Clerk keys additionally need `--production`, and `--confirm-database` must name the target database.
  - **After that:** invite everyone else from the admin portal.
- **Least-privilege test:** before launch, run it against a disposable database with the roles script applied. Set `TEST_RUNTIME_DATABASE_URL` and `TEST_MIGRATOR_DATABASE_URL` locally, then run `npm run test:postgres`.

## 5. Clerk production (done)

- **Domain:** the primary domain is `huzali.com`. The frontend API (`clerk.huzali.com`), Account Portal, email, DKIM and DMARC records are verified, and the admin sign-in page works in production.
- **Sign-up:** restricted, because administrators join by invitation only.
- **Keys:** they go only into Vercel (admin) and Railway (API). A `pk_live_` key is refused on localhost by design. Local development uses the development instance only.

## 6. Paystack

- **Webhook URL** (Paystack dashboard → Settings → API Keys & Webhooks, **test** mode): `https://api.huzali.com/v1/webhooks/paystack`.
- **Applicant return URL:** sent with each checkout (`ACADEMY_URL/apply/application`), so nothing needs setting for it in Paystack.
- **Test mode in production:** `PAYSTACK_MODE=test`, the test secret key, and `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION=true`.
- **Live mode is a separate, approved step:**
  - set the live key with `PAYSTACK_MODE=live`
  - remove `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION`
  - set the live webhook URL in Paystack's live settings
- **Operational settings** (admin → Settings, no redeploy):
  - `payments.checkoutPaused` stops new checkouts
  - `payments.checkoutChannels` chooses the channels offered

### Genuine webhook test (test mode)

1. **Preconditions:**
   - the API runs with the test key, and `/ready` answers 200
   - the webhook URL above is saved in Paystack's test settings
   - an applicant can reach checkout (see the note below)
2. **Pay** with a Paystack test card, e.g. 4084 0840 8408 4081, CVV 408, any future expiry.
3. **Check what arrived:**
   - Railway logs show `POST /v1/webhooks/paystack` answered 200.
   - In admin, the application's fee shows Paid, the payment appears under Finance → Payments, and the attempt shows Succeeded.
4. **Check repeats are harmless:** resend the event from Paystack's dashboard if available. It must not create a second payment.
5. **Check unsigned calls are refused:** a POST without a valid signature answers 401.

**Note:** applicants are returned to `ACADEMY_URL/apply/application`, which exists only when the Academy is built with `NEXT_PUBLIC_API_URL`. While the public forms stay off, run this test from a protected (non-public) Academy deployment, with `ACADEMY_URL` pointed at it for the test window, against a non-production database.

## 7. Scheduled maintenance on Railway

Create a second Railway service from the same repository:

| Setting | Value |
|---|---|
| Root Directory / Watch Paths | `/api` / `/api/**` |
| Build command | `npm run build` |
| Start command | `node --enable-source-maps dist/maintenance.js` |
| Cron Schedule | `*/10 * * * *` (UTC; Railway's minimum is 5 minutes) |
| Variables | The same as the API service. It loads the same configuration and validation rules. `DATABASE_POOL_MAX` isn't needed (it uses 2 connections) |
| Public domain | None |

Each run, in this order:

1. retries stored webhooks
2. verifies payments still in progress (abandoned or failed checkouts stay watched for 48 hours for a late payment)
3. lapses applications whose payment window ended unpaid
4. prunes rate-limit counters
5. redacts closed applications, but only once an administrator sets the retention setting

Each run exits when finished. Railway skips a run if the previous one is still going, and every step is idempotent. A failed run exits with code 1; alert on it.

## 8. Backups, monitoring, credential rotation

- **Backups:** confirm the Neon plan's point-in-time restore window. Rehearse a restore to a new branch before launch.
- **Monitoring:**
  - uptime checks on `https://api.huzali.com/health` and `/ready`
  - Railway alerts for failed deploys and failed cron runs
  - review open reconciliation issues in admin → Payments daily
  - logs are JSON with personal data redacted
- **Rotate before launch (never reuse development values):**
  - the development database password that was previously exposed
  - the Paystack test secret key
  - `RATE_LIMIT_SECRET`: a new random production value
  - production Clerk keys only if they were ever pasted into a local file or chat
- **Rotation procedure:**
  1. Create the new credential.
  2. Update Railway (both services) or Vercel.
  3. Redeploy.
  4. Confirm `/ready` and admin sign-in.
  5. Revoke the old credential.

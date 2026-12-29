# Running the API

## Processes

| Process     | Start                      | Notes                                                                               |
| ----------- | -------------------------- | ----------------------------------------------------------------------------------- |
| API         | `node dist/server.js`      | Connects as `huzali_runtime`, through Neon's pooler                                 |
| Maintenance | `node dist/maintenance.js` | Scheduled every 10 minutes; needs a **direct** connection (it holds a session lock) |

`npm run build` writes both to `dist/`. Dependencies are not bundled.

## Health

- `GET /health`: the process is serving. It does not touch the database.
- `GET /ready`: the database answered within 3 seconds; otherwise 503.

## Stopping

On SIGTERM or SIGINT the API stops accepting connections, finishes requests in
flight and closes their connections, finishes Paystack events being processed,
closes the database pool and exits 0. After 10 seconds it exits 1 regardless.
A Paystack event cut short stays stored and maintenance retries it.

An unexpected error outside a request is logged without its message's query
parameters, then the process shuts down the same way and exits 1, so the
platform restarts it.

## Limits

| Limit                                | Value                           |
| ------------------------------------ | ------------------------------- |
| Request body                         | 32 KB (Paystack webhooks 64 KB) |
| Time for a client to send a request  | 30 s                            |
| Waiting for a database connection    | 10 s                            |
| One call to Paystack                 | 15 s                            |
| Maintenance: one statement / the run | 120 s / 480 s                   |
| API database statement               | None yet; see below             |

The 30 s covers only receiving the request (then 408, up to 5 s late). Both
`requestTimeout` and `headersTimeout` must be set: Node applies the longer one,
and its own `headersTimeout` is 60 s. They do not stop a handler, a query or a
call to Paystack; each of those needs its own limit.
Nothing cancels a handler whose client has gone, so a payment being recorded
is never cut in half by an impatient browser.

### Database time limits (on in staging, not yet set in production)

Without them a blocked query waits for ever and holds one of the pool's
connections; enough of them and the API cannot answer. Neon's own default ends
only a transaction left idle for 5 minutes.

```sql
ALTER ROLE huzali_runtime IN DATABASE huzali_db SET statement_timeout = '20s';
ALTER ROLE huzali_runtime IN DATABASE huzali_db SET lock_timeout = '5s';
ALTER ROLE huzali_runtime IN DATABASE huzali_db SET idle_in_transaction_session_timeout = '30s';
```

- **On the role, not in code.** node-postgres can send these when it connects,
  but Neon accepts and silently ignores them, pooled or direct, and PgBouncer
  elsewhere refuses the connection (`08P01`). A plain `SET` is worse: it stays
  on the pooled connection and reaches other clients. Role settings work both
  ways. Checked on Neon staging in December 2026.
- **`IN DATABASE`** keeps the setting to that one database. Staging and
  production are separate Neon projects with separate roles in any case.
- **Why these values.** The slowest API query takes well under a second with
  20,000 applications. No transaction waits for Paystack or Clerk. Locks are
  held for milliseconds.
- **Maintenance** uses the same role on a direct connection. It asks for its own
  120 s statement limit through `options`, which Neon does honour, and inherits
  the other two. **Migrations** use `huzali_migrator` and are unaffected.
- **Effect.** A query over a limit fails with 57014 or 55P03, its transaction
  rolls back, the caller gets the generic 500 and the log has the code. The
  connection survives, except when a transaction sat idle: that session is
  closed (25P03) and the pool opens another. `tests/postgres/timeouts.test.ts`
  covers all of it.

To apply in production, outside intake hours: run the three statements as
`neondb_owner` in `huzali_db`. They reach new server connections only, so
restart the API, then check `SHOW statement_timeout` as `huzali_runtime`
through the pooler. Watch the logs for those codes for a day. To undo:
`ALTER ROLE huzali_runtime IN DATABASE huzali_db RESET statement_timeout` (and
the other two), then restart.

## Maintenance

One run at a time. Each step runs even if an earlier one failed, and each
record in a step is handled even if another failed:

1. `paystackEvents`: stored webhooks not yet processed (10 attempts at most)
2. `paymentChecks`: checkouts still open, or recently abandoned or failed
3. `refundChecks`, `disputeChecks`: open ones, and Paystack's last 7 days
4. `supportChecks`, `supportRefundChecks`: the same for contributions
5. `lapseUnpaid`: unpaid applications past their payment window
6. `pruneRateLimits`: counters older than a day
7. `redactClosed`: only once a retention period is set

A record that fails is rolled back, logged by id with its error code, and
retried later. A payment waits longer after each failure, up to 6 hours; a
refund or dispute goes to the back of its queue; a stored webhook is given up
after 10 attempts. If the database is gone, or Paystack fails three records in
a row, the step stops there instead of failing every record.

The last summary line has an `outcome`:

| Outcome    | Meaning                                                      | Exit |
| ---------- | ------------------------------------------------------------ | ---- |
| `complete` | Everything worked                                            | 0    |
| `partial`  | Every step finished, but some records failed                 | 1    |
| `failed`   | A step stopped (`error` names why), or the run lock was lost | 1    |

Exit 0 also covers a run skipped because another holds the lock. Exit 1 also
covers bad configuration, no database and a timeout. After `partial`, look for
`maintenance record failed`. The same record failing for a day needs a person.

## Configuration

`src/config/env.ts` checks everything at start-up and names a bad variable,
never its value. It refuses a Paystack key whose mode is not `PAYSTACK_MODE`,
Clerk keys from different kinds of instance, a `DATABASE_URL` that is not
PostgreSQL's, plain-http site addresses in production, and Paystack test mode
in production unless `PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION=true` (staging,
on the API and on maintenance).

`TRUST_PROXY_HOPS` must equal the number of proxies in front of the API.
Too low and all visitors share one rate limit; too high and a visitor can
choose their own address. Counting hops is safe only while the API cannot be
reached except through those proxies, so never expose its port directly.

## Webhook signatures

Paystack signs webhooks in two ways. While the account has a secret key it
sends both headers:

- `X-Paystack-Signature`, made with the secret key: used unless
  `PAYSTACK_WEBHOOK_SECRET` is set. Paystack calls it the old method. It has no
  timestamp, so a captured webhook could be replayed; that only makes the API
  ask Paystack again.
- `Paystack-Signature`, timestamped and made with a `whsec_` signing secret:
  the only one accepted once `PAYSTACK_WEBHOOK_SECRET` is set.

Production uses whichever that variable selects: check whether it is set on the
API service (whether, not its value). Each accepted or refused webhook logs the
`signatures` headers it carried. To move over: create a signing secret in
Paystack, confirm the logs show `paystack-signature` arriving, set the
variable, redeploy, and check that `webhook accepted` continues. To undo,
remove the variable. Webhooks refused meanwhile are not stored, but maintenance
still finds the payments. Paystack signs with both the old and new secret for a
day when a signing secret is replaced; the API holds one, so update it that
day. Do not delete the secret key: the API calls Paystack with it.

## Paystack checkouts

A checkout link cannot be cancelled: Paystack has no call for it. The only
control is an account-wide session timeout
(`/integration/payment_session_timeout`), which was off (0) in December 2026,
so a link may stay payable for as long as Paystack keeps it. The API therefore
goes on checking a link it handed out for a time, and a payment that arrives
after the application was paid, lapsed or closed is still recorded, never
allocated twice, and raised for staff under Payments.

For a reference it does not know, Paystack's verify call answers 400 with
`code: "transaction_not_found"`, not 404. Refunds and disputes do answer 404.

## Migrations

Never applied on deploy. See "Database and migrations" in the README. Take a
snapshot first. A migration must work with the API version already running,
since it is applied before the new version is deployed.

## Rolling back

Redeploy the previous commit. A release with no migration needs nothing else.
`docs/database/rollback-*.sql` undo 0008 and 0009 only while the tables they
added are empty; afterwards restore from a snapshot or fix forward.

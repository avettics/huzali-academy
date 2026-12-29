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
| API database statement               | None in code; see below         |

Do not add `statement_timeout`, `lock_timeout` or
`idle_in_transaction_session_timeout` to the API's connection options. They
are sent as start-up parameters, which a transaction pooler may refuse, and
then no connection opens at all. Set them on the `huzali_runtime` role.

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
choose their own address.

## Migrations

Never applied on deploy. See "Database and migrations" in the README. Take a
snapshot first. A migration must work with the API version already running,
since it is applied before the new version is deployed.

## Rolling back

Redeploy the previous commit. A release with no migration needs nothing else.
`docs/database/rollback-*.sql` undo 0008 and 0009 only while the tables they
added are empty; afterwards restore from a snapshot or fix forward.

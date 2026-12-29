# Testing the API

| Command                 | What runs                                                                                                        | Needs                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `npm test`              | Unit, service and HTTP tests, each on its own in-process PostgreSQL (PGlite)                                     | Nothing                |
| `npm run test:postgres` | Real PostgreSQL 18: concurrency, restricted roles, migrations, the built maintenance job and server as processes | PostgreSQL 18 binaries |
| `npm run test:all`      | Both                                                                                                             | PostgreSQL 18 binaries |

Nothing is skipped. If `test:postgres` finds no server it fails and says what
to install.

## The PostgreSQL server

By default `test:postgres` starts a throwaway server and removes it at the
end: loopback only, a random port, random passwords, its own temporary folder.
It builds `dist/`, migrates two databases, applies
`docs/database/least-privilege-roles.sql` to them and connects as
`huzali_runtime` and `huzali_migrator`, as production does.

It looks for `initdb` and `pg_ctl` in `TEST_POSTGRES_BIN`, then
`/usr/lib/postgresql/18/bin`, Homebrew's `postgresql@18`, then `PATH`.

```bash
sudo apt install postgresql-18          # Debian/Ubuntu, from apt.postgresql.org
brew install postgresql@18              # macOS
TEST_POSTGRES_BIN=/path/to/bin npm run test:postgres
```

To use an existing test server instead, set `TEST_DATABASE_URL` (a
maintenance database on a server where the role may create databases) and all
four of these, each naming a disposable, migrated `huzali_roles_test*`
database with the role script applied:

- `TEST_RUNTIME_DATABASE_URL`, `TEST_MIGRATOR_DATABASE_URL`
- `TEST_MAINTENANCE_RUNTIME_URL`, `TEST_MAINTENANCE_MIGRATOR_URL` (a second
  database, direct connections)

Never use production. Databases named like the operational ones are refused.

## Races and failures

- `tests/postgres/checkout.test.ts`: checkout against payments, webhooks and
  staff decisions at the same moment. The competing event runs inside the
  simulated Paystack call, or while PostgreSQL reports the checkout waiting for
  its lock, so nothing depends on timing.
- `tests/integration/maintenance-records.test.ts`: a database trigger makes a
  chosen record fail for real.
- `tests/postgres/timeouts.test.ts`: database time limits, a full pool, and the
  database disappearing during maintenance.
- `tests/postgres/server.test.ts`: the built server with slow clients, blocked
  handlers and shutdown. One test waits out the real 30 s limit.

## External services

Paystack and Clerk are never contacted. Paystack is a stand-in behind the real
client code (`tests/support/paystack.ts`). Clerk tokens are signed with a local
key and verified by the real Clerk SDK (`tests/support/app.ts`).

## Before a release

```bash
npm run lint && npm run typecheck && npm run format:check
npm run db:check          # migration files are consistent
npm run openapi:check     # openapi.json is what the code generates
npm run test:all
npm run build
npm audit --omit=dev      # what runs in production
```

`npm test` keeps to two workers because each holds a PostgreSQL in memory.

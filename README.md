# Huzali

Huzali Beauty Academy's website and administration, in three apps:

| Folder | What it is | Runs on (development) |
| --- | --- | --- |
| [`academy/`](academy/README.md) | Public Academy website (Next.js): courses, admissions, applications and payment, partnerships, contact | http://localhost:3000 |
| [`admin/`](admin/README.md) | Administration portal (Next.js, Clerk sign-in): Academy setup, admissions, payments, enquiries, administrators | http://localhost:3001 |
| [`api/`](api/README.md) | Backend (Fastify, PostgreSQL via Drizzle): owns the database, migrations and all business rules | http://localhost:4000 |

Each app has its own `package.json`, `.env.example` and README with setup
and checks. The websites talk to the API only; the API's OpenAPI document
(`api/openapi.json`) generates their typed clients (`npm run api:types`).

Secrets live only in each app's local `.env` / `.env.local` files, which are
never committed.

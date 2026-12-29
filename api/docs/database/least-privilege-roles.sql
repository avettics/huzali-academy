-- Huzali API: least-privilege database roles.
--
-- PREPARED, NOT APPLIED. Review, then run once per database (development
-- first; production only with approval) with psql, connected as the current
-- owner role (neondb_owner) to the target database:
--
--   psql "$OWNER_DIRECT_URL" -v ON_ERROR_STOP=1 -f docs/database/least-privilege-roles.sql
--
-- Then set both passwords. On Neon, NOT with psql \password: Neon accepts
-- only plaintext passwords and rejects the SCRAM hash \password sends. Use
-- ~/huzali-prod-roles.sh (kept outside this repository), which sends a random
-- password in ALTER ROLE ... PASSWORD over TLS verify-full, on stdin, never
-- printed. Roles are created here in SQL, not in the Neon console: roles
-- made in the console join neon_superuser, which would defeat the purpose.
-- Roles belong to the whole Neon branch, so run this on the intended branch.
--
-- Result:
--   huzali_migrator  owns the schema; used only by `npm run db:migrate`
--                    (DATABASE_URL_UNPOOLED).
--   huzali_runtime   what the API connects as (DATABASE_URL). Reads and
--                    writes rows, cannot change the schema, cannot rewrite
--                    or delete audit history, can delete only from the six
--                    tables where the services remove rows, and cannot see
--                    the migration history.

\set ON_ERROR_STOP 1
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'huzali_migrator') THEN
    CREATE ROLE huzali_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'huzali_runtime') THEN
    CREATE ROLE huzali_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      CONNECTION LIMIT 40;
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO huzali_migrator, huzali_runtime', current_database());
END $$;

-- The owner must be able to act as the migrator to hand objects over to it.
GRANT huzali_migrator TO CURRENT_USER;

-- The migrator owns every schema object (tables carry their sequences).
GRANT USAGE, CREATE ON SCHEMA public TO huzali_migrator;
ALTER SCHEMA drizzle OWNER TO huzali_migrator;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT format('%I.%I', schemaname, tablename) AS t
           FROM pg_tables WHERE schemaname IN ('public', 'drizzle') LOOP
    EXECUTE 'ALTER TABLE ' || r.t || ' OWNER TO huzali_migrator';
  END LOOP;
  FOR r IN SELECT format('%I.%I', n.nspname, t.typname) AS ty
           FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname = 'public' AND t.typtype = 'e' LOOP
    EXECUTE 'ALTER TYPE ' || r.ty || ' OWNER TO huzali_migrator';
  END LOOP;
  FOR r IN SELECT format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) AS f
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' LOOP
    EXECUTE 'ALTER FUNCTION ' || r.f || ' OWNER TO huzali_migrator';
  END LOOP;
END $$;

-- Runtime: rows only.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO huzali_runtime;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO huzali_runtime;
-- Append-only audit log: no UPDATE (FOR UPDATE locks are never taken on it).
REVOKE UPDATE ON audit_events FROM huzali_runtime;
-- The only tables the services delete from.
GRANT DELETE ON admin_permissions, curriculum_modules, fee_definitions,
  intake_offerings, rate_limit_buckets, training_classes TO huzali_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO huzali_runtime;

-- Tables added by future migrations: rows readable and writable by default;
-- any DELETE or audit-style restriction is granted in that migration.
ALTER DEFAULT PRIVILEGES FOR ROLE huzali_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO huzali_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE huzali_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO huzali_runtime;

COMMIT;

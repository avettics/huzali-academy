-- EMERGENCY ROLLBACK of migration 0009 (support contributions). NOT a
-- normal step: the usual rollback is to redeploy the previous API build,
-- which never touches the 0009 tables. Use this only if the 0009 schema
-- itself must go, and only with approval.
--
-- Run as huzali_migrator (it owns every object), in one transaction:
--   psql "$MIGRATOR_DIRECT_URL" -v ON_ERROR_STOP=1 -f docs/database/rollback-0009.sql
--
-- It refuses to run once any contribution exists: from then on, keep the
-- tables (switch support off with the support.enabled setting) or restore
-- from a point in time; never delete financial history.

\set ON_ERROR_STOP 1
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM support_contributions) OR EXISTS (SELECT 1 FROM support_refunds) THEN
    RAISE EXCEPTION 'support contributions exist: rollback refused';
  END IF;
END $$;

DROP TABLE support_refunds;
DROP TABLE support_contributions;
DROP FUNCTION support_refunds_guard();
DROP FUNCTION support_contributions_guard();

-- Forget 0009, so the migration runner offers it again.
-- 1798059838524 is 0009's timestamp in drizzle/meta/_journal.json.
DO $$
DECLARE removed int;
BEGIN
  DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1798059838524;
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed <> 1 OR EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at > 1798059838524) THEN
    RAISE EXCEPTION 'expected 0009 to be the last applied migration';
  END IF;
END $$;

COMMIT;

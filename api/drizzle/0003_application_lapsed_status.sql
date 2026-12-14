-- Unpaid application whose payment window ended. PostgreSQL cannot use a
-- new enum value in the transaction that adds it, so 0004 (which uses it)
-- must be committed separately: scripts/migrate.ts applies each pending
-- migration in its own transaction.
ALTER TYPE "public"."application_status" ADD VALUE 'lapsed';
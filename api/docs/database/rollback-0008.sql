-- EMERGENCY ROLLBACK of migration 0008 (refunds and disputes). NOT a
-- normal step: the usual rollback is to redeploy the previous API build,
-- which runs unchanged on the 0008 schema (tested). Use this only if the
-- 0008 schema itself must go, and only with approval.
--
-- Run as huzali_migrator (it owns every object), in one transaction:
--   psql "$MIGRATOR_DIRECT_URL" -v ON_ERROR_STOP=1 -f docs/database/rollback-0008.sql
--
-- It refuses to run once 0008 holds any data (a refund, a dispute, a
-- refunded payment, a refund or dispute issue, a recorded outcome, a
-- payment reopening or a staff allocation):
-- from then on, restore from the pre-migration Neon branch or point in
-- time instead (docs/operations.md, "Rolling back"), never delete financial history.
--
-- Left in place, unused by the previous build and harmless: the enum
-- values 'refunded' (payment_status) and the five refund and dispute
-- issue kinds. PostgreSQL cannot drop an enum value without rebuilding
-- the type.

\set ON_ERROR_STOP 1
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM payment_refunds)
     OR EXISTS (SELECT 1 FROM payment_disputes)
     OR EXISTS (SELECT 1 FROM payment_reopenings)
     OR EXISTS (SELECT 1 FROM payment_allocations WHERE allocated_by_admin_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM payments WHERE status::text = 'refunded')
     OR EXISTS (SELECT 1 FROM reconciliation_issues
                WHERE refund_id IS NOT NULL OR dispute_id IS NOT NULL
                   OR resolution_outcome IS NOT NULL
                   OR kind::text IN ('refund_needs_attention', 'refund_failed', 'refund_unmatched',
                                     'dispute_opened', 'dispute_resolved')) THEN
    RAISE EXCEPTION 'migration 0008 already holds refund or dispute data; restore instead of rolling back';
  END IF;
  IF (SELECT count(*) FROM payment_allocations a
      GROUP BY payment_id, obligation_id ORDER BY 1 DESC LIMIT 1) > 1 THEN
    RAISE EXCEPTION 'a payment holds two allocations to one fee; the 0000 unique key cannot be restored';
  END IF;
END $$;

-- Triggers and functions 0008 added.
DROP TRIGGER payments_refund_guard ON payments;
DROP FUNCTION payments_refund_guard();
DROP TRIGGER payment_refunds_guard ON payment_refunds;
DROP FUNCTION payment_refunds_guard();
DROP TRIGGER payment_disputes_guard ON payment_disputes;
DROP FUNCTION payment_disputes_guard();
DROP TRIGGER payment_reopenings_guard ON payment_reopenings;
DROP FUNCTION payment_reopenings_guard();

-- Functions 0008 replaced, back to their 0001 and 0006 versions.
CREATE OR REPLACE FUNCTION payment_allocations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payment record;
  obligation record;
  allocated bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment allocations cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.obligation_id IS DISTINCT FROM OLD.obligation_id
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR OLD.reversed_at IS NOT NULL
       OR NEW.reversed_at IS NULL THEN
      RAISE EXCEPTION 'payment allocations can only be marked reversed, once'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a new allocation cannot already be reversed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT application_id, amount_minor, currency, status INTO payment
    FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT application_id, amount_minor, currency, status INTO obligation
    FROM fee_obligations WHERE id = NEW.obligation_id FOR UPDATE;
  IF payment.status <> 'confirmed' THEN
    RAISE EXCEPTION 'only confirmed payments can be allocated' USING ERRCODE = 'check_violation';
  END IF;
  IF obligation.status <> 'outstanding' THEN
    RAISE EXCEPTION 'only outstanding obligations can receive payments' USING ERRCODE = 'check_violation';
  END IF;
  IF payment.application_id <> obligation.application_id THEN
    RAISE EXCEPTION 'a payment can only settle its own application''s fees' USING ERRCODE = 'check_violation';
  END IF;
  IF payment.currency <> obligation.currency THEN
    RAISE EXCEPTION 'payment and obligation currencies differ' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount_minor), 0) INTO allocated
    FROM payment_allocations WHERE payment_id = NEW.payment_id AND reversed_at IS NULL;
  IF allocated + NEW.amount_minor > payment.amount_minor THEN
    RAISE EXCEPTION 'allocation exceeds the payment amount' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount_minor), 0) INTO allocated
    FROM payment_allocations WHERE obligation_id = NEW.obligation_id AND reversed_at IS NULL;
  IF allocated + NEW.amount_minor > obligation.amount_minor THEN
    RAISE EXCEPTION 'allocation exceeds the amount owed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;


CREATE OR REPLACE FUNCTION reconciliation_issues_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reconciliation issues cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.payment_attempt_id IS DISTINCT FROM OLD.payment_attempt_id
     OR NEW.details IS DISTINCT FROM OLD.details
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id)
     OR OLD.status = 'resolved' THEN
    RAISE EXCEPTION 'a reconciliation issue can only be resolved, once'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

-- reconciliation_issues back to its 0006 shape.
DROP INDEX reconciliation_issues_application_idx;
DROP INDEX reconciliation_issues_kind_attempt_key;
DROP INDEX reconciliation_issues_kind_refund_key;
DROP INDEX reconciliation_issues_kind_dispute_key;
ALTER TABLE reconciliation_issues
  DROP CONSTRAINT reconciliation_issues_outcome,
  DROP CONSTRAINT reconciliation_issues_one_subject,
  DROP COLUMN resolution_outcome,
  DROP COLUMN refund_id,
  DROP COLUMN dispute_id,
  ADD CONSTRAINT reconciliation_issues_kind_attempt_key UNIQUE (kind, payment_attempt_id);

-- payment_allocations back to its 0000 unique key.
DROP INDEX payment_allocations_live_payment_obligation_key;
DROP INDEX payment_allocations_request_key;
ALTER TABLE payment_allocations
  DROP CONSTRAINT payment_allocations_staff,
  DROP COLUMN allocated_by_admin_id,
  DROP COLUMN reason,
  DROP COLUMN request_key,
  ADD CONSTRAINT payment_allocations_payment_obligation_key UNIQUE (payment_id, obligation_id);

DROP TABLE payment_reopenings;
DROP TABLE payment_refunds;
DROP TABLE payment_disputes;
DROP TYPE payment_refund_status;
DROP TYPE reconciliation_outcome;

-- Forget 0008, so the migration runner offers it again.
-- 1797722747981 is 0008's timestamp in drizzle/meta/_journal.json.
DO $$
DECLARE removed int;
BEGIN
  DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797722747981;
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed <> 1 OR EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at > 1797722747981) THEN
    RAISE EXCEPTION 'expected 0008 to be the last applied migration';
  END IF;
END $$;

COMMIT;

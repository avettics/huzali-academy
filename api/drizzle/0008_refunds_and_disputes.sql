-- Refunds and disputes (chargebacks) of online payments. Additive: two new
-- tables (plus payment_reopenings), two new enum types, new enum values (not used in this migration,
-- since PostgreSQL cannot use a value in the transaction that adds it), three
-- nullable columns and an index on reconciliation_issues, and guard
-- triggers. Existing
-- rows are unchanged. Two unique constraints become partial unique indexes
-- that accept every existing row:
--   payment_allocations: one LIVE allocation per payment and fee (a partial
--     refund reverses an allocation and records a smaller one in its place);
--   reconciliation_issues: one issue per kind and attempt, or per kind and
--     refund or dispute.
CREATE TYPE "public"."payment_refund_status" AS ENUM('pending', 'processing', 'needs_attention', 'failed', 'processed');--> statement-breakpoint
ALTER TYPE "public"."payment_status" ADD VALUE IF NOT EXISTS 'refunded';--> statement-breakpoint
ALTER TYPE "public"."reconciliation_issue_kind" ADD VALUE IF NOT EXISTS 'refund_needs_attention';--> statement-breakpoint
ALTER TYPE "public"."reconciliation_issue_kind" ADD VALUE IF NOT EXISTS 'refund_failed';--> statement-breakpoint
ALTER TYPE "public"."reconciliation_issue_kind" ADD VALUE IF NOT EXISTS 'refund_unmatched';--> statement-breakpoint
ALTER TYPE "public"."reconciliation_issue_kind" ADD VALUE IF NOT EXISTS 'dispute_opened';--> statement-breakpoint
ALTER TYPE "public"."reconciliation_issue_kind" ADD VALUE IF NOT EXISTS 'dispute_resolved';--> statement-breakpoint
CREATE TABLE "payment_disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_dispute_id" text NOT NULL,
	"status" text NOT NULL,
	"resolution" text,
	"refund_amount_minor" bigint,
	"currency" char(3),
	"due_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_disputes_provider_dispute_key" UNIQUE("provider","provider_dispute_id"),
	CONSTRAINT "payment_disputes_provider" CHECK ("payment_disputes"."provider" = 'paystack')
);
--> statement-breakpoint
CREATE TABLE "payment_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_refund_id" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"status" "payment_refund_status" NOT NULL,
	"provider_status" text NOT NULL,
	"provider_dispute_id" text,
	"refunded_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_refunds_provider_refund_key" UNIQUE("provider","provider_refund_id"),
	CONSTRAINT "payment_refunds_amount_positive" CHECK ("payment_refunds"."amount_minor" > 0),
	CONSTRAINT "payment_refunds_provider" CHECK ("payment_refunds"."provider" = 'paystack'),
	CONSTRAINT "payment_refunds_applied_when_processed" CHECK ("payment_refunds"."applied_at" IS NULL OR "payment_refunds"."status" = 'processed')
);
--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP CONSTRAINT "payment_allocations_payment_obligation_key";--> statement-breakpoint
ALTER TABLE "reconciliation_issues" DROP CONSTRAINT "reconciliation_issues_kind_attempt_key";--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD COLUMN "refund_id" uuid;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD COLUMN "dispute_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_disputes" ADD CONSTRAINT "payment_disputes_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_disputes_payment_idx" ON "payment_disputes" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payment_disputes_open_idx" ON "payment_disputes" USING btree ("last_checked_at") WHERE "payment_disputes"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "payment_refunds_payment_idx" ON "payment_refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payment_refunds_open_idx" ON "payment_refunds" USING btree ("last_checked_at") WHERE "payment_refunds"."status" IN ('pending', 'processing', 'needs_attention');--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_refund_id_payment_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."payment_refunds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_dispute_id_payment_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."payment_disputes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_allocations_live_payment_obligation_key" ON "payment_allocations" USING btree ("payment_id","obligation_id") WHERE "payment_allocations"."reversed_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_issues_kind_attempt_key" ON "reconciliation_issues" USING btree ("kind","payment_attempt_id") WHERE "reconciliation_issues"."refund_id" IS NULL AND "reconciliation_issues"."dispute_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_issues_kind_refund_key" ON "reconciliation_issues" USING btree ("kind","refund_id") WHERE "reconciliation_issues"."refund_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_issues_kind_dispute_key" ON "reconciliation_issues" USING btree ("kind","dispute_id") WHERE "reconciliation_issues"."dispute_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_one_subject" CHECK ("reconciliation_issues"."refund_id" IS NULL OR "reconciliation_issues"."dispute_id" IS NULL);--> statement-breakpoint
CREATE TYPE "public"."reconciliation_outcome" AS ENUM('payment_reopened', 'fee_not_outstanding', 'refer_to_admissions', 'payment_reversed', 'acknowledged');--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD COLUMN "resolution_outcome" "reconciliation_outcome";--> statement-breakpoint
CREATE INDEX "reconciliation_issues_application_idx" ON "reconciliation_issues" USING btree ("application_id","status");--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_outcome" CHECK ("reconciliation_issues"."resolution_outcome" IS NULL OR "reconciliation_issues"."status" = 'resolved');
--> statement-breakpoint
CREATE TABLE "payment_reopenings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"reopened_by_admin_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_reopenings_reason" CHECK (length(trim("payment_reopenings"."reason")) >= 3)
);
--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "allocated_by_admin_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN "request_key" uuid;--> statement-breakpoint
ALTER TABLE "payment_reopenings" ADD CONSTRAINT "payment_reopenings_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reopenings" ADD CONSTRAINT "payment_reopenings_reopened_by_admin_id_admin_users_id_fk" FOREIGN KEY ("reopened_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_reopenings_application_idx" ON "payment_reopenings" USING btree ("application_id","created_at");--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_allocated_by_admin_id_admin_users_id_fk" FOREIGN KEY ("allocated_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_allocations_request_key" ON "payment_allocations" USING btree ("request_key");--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_staff" CHECK (("payment_allocations"."allocated_by_admin_id" IS NULL) = ("payment_allocations"."reason" IS NULL));
--> statement-breakpoint

-- Allocations (replaces the 0001 function; same rules) now count a payment
-- as its amount less the refunds applied to it, and who allocated it, why,
-- and the request key are fixed like the rest.
CREATE OR REPLACE FUNCTION payment_allocations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payment record;
  obligation record;
  allocated bigint;
  refunded bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment allocations cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.obligation_id IS DISTINCT FROM OLD.obligation_id
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.allocated_by_admin_id IS DISTINCT FROM OLD.allocated_by_admin_id
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.request_key IS DISTINCT FROM OLD.request_key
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
  SELECT coalesce(sum(amount_minor), 0) INTO refunded
    FROM payment_refunds WHERE payment_id = NEW.payment_id AND applied_at IS NOT NULL;
  SELECT coalesce(sum(amount_minor), 0) INTO allocated
    FROM payment_allocations WHERE payment_id = NEW.payment_id AND reversed_at IS NULL;
  IF allocated + NEW.amount_minor > payment.amount_minor - refunded THEN
    RAISE EXCEPTION 'allocation exceeds the payment amount' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount_minor), 0) INTO allocated
    FROM payment_allocations WHERE obligation_id = NEW.obligation_id AND reversed_at IS NULL;
  IF allocated + NEW.amount_minor > obligation.amount_minor THEN
    RAISE EXCEPTION 'allocation exceeds the amount owed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- Refunds: never deleted; payment, provider id, amount and currency fixed;
-- "processed" and "failed" final; applied at most once, only when
-- processed, and only within the payment's currency and amount (checked
-- under a lock on the payment, so concurrent refunds queue).
CREATE FUNCTION payment_refunds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payment record;
  applied bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment refunds cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.provider_refund_id IS DISTINCT FROM OLD.provider_refund_id
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'a refund''s payment, provider id, amount and currency cannot change'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD.status IN ('processed', 'failed') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'a processed or failed refund is final' USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD.applied_at IS NOT NULL AND NEW.applied_at IS DISTINCT FROM OLD.applied_at THEN
      RAISE EXCEPTION 'an applied refund stays applied' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  IF NEW.applied_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.applied_at IS NULL) THEN
    SELECT amount_minor, currency INTO payment FROM payments WHERE id = NEW.payment_id FOR UPDATE;
    IF payment.currency <> NEW.currency THEN
      RAISE EXCEPTION 'a refund must be in its payment''s currency' USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(sum(amount_minor), 0) INTO applied
      FROM payment_refunds
      WHERE payment_id = NEW.payment_id AND applied_at IS NOT NULL AND id <> NEW.id;
    IF applied + NEW.amount_minor > payment.amount_minor THEN
      RAISE EXCEPTION 'refunds exceed the payment amount' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_refunds_guard BEFORE INSERT OR UPDATE OR DELETE ON payment_refunds
  FOR EACH ROW EXECUTE FUNCTION payment_refunds_guard();
--> statement-breakpoint

-- Disputes: never deleted; the payment and the provider's id are fixed.
CREATE FUNCTION payment_disputes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment disputes cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.payment_id IS DISTINCT FROM OLD.payment_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.provider_dispute_id IS DISTINCT FROM OLD.provider_dispute_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a dispute''s payment and provider id cannot change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_disputes_guard BEFORE UPDATE OR DELETE ON payment_disputes
  FOR EACH ROW EXECUTE FUNCTION payment_disputes_guard();
--> statement-breakpoint

-- Payments: "refunded" only when applied refunds cover the whole amount,
-- and final.
CREATE FUNCTION payments_refund_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  applied bigint;
BEGIN
  IF OLD.status::text = 'refunded' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'a refunded payment is final' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status::text = 'refunded' AND OLD.status::text <> 'refunded' THEN
    SELECT coalesce(sum(amount_minor), 0) INTO applied
      FROM payment_refunds WHERE payment_id = NEW.id AND applied_at IS NOT NULL;
    IF applied <> NEW.amount_minor THEN
      RAISE EXCEPTION 'a payment is refunded only when refunds cover all of it'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_refund_guard BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_refund_guard();
--> statement-breakpoint

-- Issues (replaces the 0006 function): the refund or dispute an issue is
-- about is fixed too, and the outcome is set only with the resolution.
CREATE OR REPLACE FUNCTION reconciliation_issues_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reconciliation issues cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.payment_attempt_id IS DISTINCT FROM OLD.payment_attempt_id
     OR NEW.details IS DISTINCT FROM OLD.details
     OR NEW.refund_id IS DISTINCT FROM OLD.refund_id
     OR NEW.dispute_id IS DISTINCT FROM OLD.dispute_id
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id)
     OR OLD.status = 'resolved' THEN
    RAISE EXCEPTION 'a reconciliation issue can only be resolved, once'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- Payment reopenings: a record of a staff decision, never edited or deleted.
CREATE FUNCTION payment_reopenings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payment reopenings cannot be changed or deleted' USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_reopenings_guard BEFORE UPDATE OR DELETE ON payment_reopenings
  FOR EACH ROW EXECUTE FUNCTION payment_reopenings_guard();

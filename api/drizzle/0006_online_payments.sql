-- Online payments through Paystack hosted checkout (Phase 4B). Additive:
-- new tables and nullable columns only; existing rows, constraints,
-- triggers and audit history are unchanged. Existing payments are all
-- source 'applicant' or 'admin', so payments_provider_details holds for them.
CREATE TYPE "public"."payment_attempt_status" AS ENUM('initializing', 'pending', 'unknown', 'succeeded', 'failed', 'abandoned', 'mismatch');--> statement-breakpoint
CREATE TYPE "public"."reconciliation_issue_kind" AS ENUM('amount_mismatch', 'currency_mismatch', 'mode_mismatch', 'duplicate_success', 'paid_after_close', 'provider_reversed');--> statement-breakpoint
CREATE TYPE "public"."reconciliation_issue_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"obligation_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"mode" text NOT NULL,
	"reference" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"status" "payment_attempt_status" DEFAULT 'initializing' NOT NULL,
	"checkout_url" text,
	"provider_transaction_id" text,
	"channel" text,
	"provider_status" text,
	"resolved_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"check_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_reference_key" UNIQUE("reference"),
	CONSTRAINT "payment_attempts_amount_positive" CHECK ("payment_attempts"."amount_minor" > 0),
	CONSTRAINT "payment_attempts_provider" CHECK ("payment_attempts"."provider" = 'paystack'),
	CONSTRAINT "payment_attempts_mode" CHECK ("payment_attempts"."mode" IN ('test', 'live')),
	CONSTRAINT "payment_attempts_reference_format" CHECK ("payment_attempts"."reference" ~ '^[A-Za-z0-9.=-]{8,100}$'),
	CONSTRAINT "payment_attempts_checkout_url_https" CHECK ("payment_attempts"."checkout_url" IS NULL OR "payment_attempts"."checkout_url" LIKE 'https://%')
);
--> statement-breakpoint
CREATE TABLE "payment_provider_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"event_type" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"reference" text,
	"provider_transaction_id" text,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	CONSTRAINT "payment_provider_events_dedupe_key" UNIQUE("provider","dedupe_key"),
	CONSTRAINT "payment_provider_events_provider" CHECK ("payment_provider_events"."provider" = 'paystack')
);
--> statement-breakpoint
CREATE TABLE "reconciliation_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "reconciliation_issue_kind" NOT NULL,
	"status" "reconciliation_issue_status" DEFAULT 'open' NOT NULL,
	"application_id" uuid NOT NULL,
	"payment_attempt_id" uuid NOT NULL,
	"payment_id" uuid,
	"details" jsonb NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by_admin_id" uuid,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reconciliation_issues_kind_attempt_key" UNIQUE("kind","payment_attempt_id"),
	CONSTRAINT "reconciliation_issues_resolution" CHECK (("reconciliation_issues"."status" = 'resolved') = ("reconciliation_issues"."resolved_at" IS NOT NULL AND "reconciliation_issues"."resolved_by_admin_id" IS NOT NULL AND "reconciliation_issues"."resolution_note" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "provider" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "provider_transaction_id" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "payment_attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_obligation_id_fee_obligations_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."fee_obligations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_payment_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("payment_attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_issues" ADD CONSTRAINT "reconciliation_issues_resolved_by_admin_id_admin_users_id_fk" FOREIGN KEY ("resolved_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_one_open_per_obligation" ON "payment_attempts" USING btree ("obligation_id") WHERE "payment_attempts"."status" IN ('initializing', 'pending', 'unknown');--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_provider_transaction_key" ON "payment_attempts" USING btree ("provider","provider_transaction_id") WHERE "payment_attempts"."provider_transaction_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payment_attempts_application_idx" ON "payment_attempts" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "payment_attempts_open_idx" ON "payment_attempts" USING btree ("next_check_at") WHERE "payment_attempts"."status" IN ('initializing', 'pending', 'unknown');--> statement-breakpoint
CREATE INDEX "payment_provider_events_unprocessed_idx" ON "payment_provider_events" USING btree ("received_at") WHERE "payment_provider_events"."processed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "reconciliation_issues_open_idx" ON "reconciliation_issues" USING btree ("created_at") WHERE "reconciliation_issues"."status" = 'open';--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_payment_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("payment_attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_transaction_key" ON "payments" USING btree ("provider","provider_transaction_id") WHERE "payments"."provider_transaction_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_attempt_key" ON "payments" USING btree ("payment_attempt_id") WHERE "payments"."payment_attempt_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_provider_details" CHECK (("payments"."source" = 'provider') = ("payments"."provider" IS NOT NULL AND "payments"."provider_transaction_id" IS NOT NULL AND "payments"."payment_attempt_id" IS NOT NULL));
--> statement-breakpoint

-- Payment attempts: the money, links, reference, provider and mode are
-- fixed once created; "succeeded" is final; attempts are never deleted.
CREATE FUNCTION payment_attempts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment attempts cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.obligation_id IS DISTINCT FROM OLD.obligation_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'a payment attempt''s application, fee, reference, provider, mode and amount cannot change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'succeeded' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'a succeeded payment attempt is final' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.provider_transaction_id IS NOT NULL
     AND NEW.provider_transaction_id IS DISTINCT FROM OLD.provider_transaction_id THEN
    RAISE EXCEPTION 'a payment attempt''s provider transaction cannot change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_attempts_guard BEFORE UPDATE OR DELETE ON payment_attempts
  FOR EACH ROW EXECUTE FUNCTION payment_attempts_guard();
--> statement-breakpoint

-- Payments: the provider details of an online payment are fixed too (the
-- 0001 guard still fixes application, source, amount, currency, method).
CREATE FUNCTION payments_provider_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.provider_transaction_id IS DISTINCT FROM OLD.provider_transaction_id
     OR NEW.payment_attempt_id IS DISTINCT FROM OLD.payment_attempt_id THEN
    RAISE EXCEPTION 'a payment''s provider details cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_provider_guard BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_provider_guard();
--> statement-breakpoint

-- Provider events: the received event is fixed; only processing state changes.
CREATE FUNCTION payment_provider_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment provider events cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
     OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.provider_transaction_id IS DISTINCT FROM OLD.provider_transaction_id
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.received_at IS DISTINCT FROM OLD.received_at THEN
    RAISE EXCEPTION 'only the processing state of a provider event can change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_provider_events_guard BEFORE UPDATE OR DELETE ON payment_provider_events
  FOR EACH ROW EXECUTE FUNCTION payment_provider_events_guard();
--> statement-breakpoint

-- Reconciliation issues: what was found is fixed; an issue can be resolved
-- once, and is never deleted.
CREATE FUNCTION reconciliation_issues_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
--> statement-breakpoint
CREATE TRIGGER reconciliation_issues_guard BEFORE UPDATE OR DELETE ON reconciliation_issues
  FOR EACH ROW EXECUTE FUNCTION reconciliation_issues_guard();

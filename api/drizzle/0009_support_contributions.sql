CREATE TABLE "support_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"submission_key" uuid NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"provider" text NOT NULL,
	"mode" text NOT NULL,
	"status" "payment_attempt_status" DEFAULT 'initializing' NOT NULL,
	"checkout_url" text,
	"provider_transaction_id" text,
	"channel" text,
	"provider_status" text,
	"paid_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"check_count" integer DEFAULT 0 NOT NULL,
	"privacy_notice_version" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_contributions_reference_key" UNIQUE("reference"),
	CONSTRAINT "support_contributions_submission_key" UNIQUE("submission_key"),
	CONSTRAINT "support_contributions_amount_positive" CHECK ("support_contributions"."amount_minor" > 0),
	CONSTRAINT "support_contributions_provider" CHECK ("support_contributions"."provider" = 'paystack'),
	CONSTRAINT "support_contributions_mode" CHECK ("support_contributions"."mode" IN ('test', 'live')),
	CONSTRAINT "support_contributions_reference_format" CHECK ("support_contributions"."reference" ~ '^HZS-[A-Z0-9]{16}$'),
	CONSTRAINT "support_contributions_checkout_url_https" CHECK ("support_contributions"."checkout_url" IS NULL OR "support_contributions"."checkout_url" LIKE 'https://%'),
	CONSTRAINT "support_contributions_paid_when_succeeded" CHECK (("support_contributions"."status" = 'succeeded') = ("support_contributions"."paid_at" IS NOT NULL AND "support_contributions"."provider_transaction_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "support_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contribution_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_refund_id" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"status" "payment_refund_status" NOT NULL,
	"provider_status" text NOT NULL,
	"refunded_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_refunds_provider_refund_key" UNIQUE("provider","provider_refund_id"),
	CONSTRAINT "support_refunds_amount_positive" CHECK ("support_refunds"."amount_minor" > 0),
	CONSTRAINT "support_refunds_provider" CHECK ("support_refunds"."provider" = 'paystack')
);
--> statement-breakpoint
ALTER TABLE "support_refunds" ADD CONSTRAINT "support_refunds_contribution_id_support_contributions_id_fk" FOREIGN KEY ("contribution_id") REFERENCES "public"."support_contributions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "support_contributions_provider_transaction_key" ON "support_contributions" USING btree ("provider","provider_transaction_id") WHERE "support_contributions"."provider_transaction_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "support_contributions_created_idx" ON "support_contributions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "support_contributions_open_idx" ON "support_contributions" USING btree ("next_check_at") WHERE "support_contributions"."next_check_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "support_refunds_contribution_idx" ON "support_refunds" USING btree ("contribution_id");--> statement-breakpoint
CREATE INDEX "support_refunds_open_idx" ON "support_refunds" USING btree ("last_checked_at") WHERE "support_refunds"."status" IN ('pending', 'processing', 'needs_attention');--> statement-breakpoint

-- Contributions: never deleted. The reference, submission key, contributor
-- consent, amount, currency, provider and mode are fixed; a transaction id,
-- once known, is fixed; "succeeded" is final, with its payment details.
CREATE FUNCTION support_contributions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'support contributions cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.submission_key IS DISTINCT FROM OLD.submission_key
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.privacy_notice_version IS DISTINCT FROM OLD.privacy_notice_version
     OR NEW.consented_at IS DISTINCT FROM OLD.consented_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a contribution''s reference, amount, currency, mode and consent cannot change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.provider_transaction_id IS NOT NULL
     AND NEW.provider_transaction_id IS DISTINCT FROM OLD.provider_transaction_id THEN
    RAISE EXCEPTION 'a contribution''s transaction cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'succeeded' AND (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
       OR NEW.channel IS DISTINCT FROM OLD.channel) THEN
    RAISE EXCEPTION 'a succeeded contribution is final' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER support_contributions_guard BEFORE UPDATE OR DELETE ON support_contributions
  FOR EACH ROW EXECUTE FUNCTION support_contributions_guard();
--> statement-breakpoint

-- Contribution refunds: never deleted; the contribution, provider id,
-- amount and currency fixed; "processed" and "failed" final; only for a
-- succeeded contribution, in its currency.
CREATE FUNCTION support_refunds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  contribution record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'support refunds cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.contribution_id IS DISTINCT FROM OLD.contribution_id
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.provider_refund_id IS DISTINCT FROM OLD.provider_refund_id
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'a refund''s contribution, provider id, amount and currency cannot change'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD.status IN ('processed', 'failed') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'a processed or failed refund is final' USING ERRCODE = 'restrict_violation';
    END IF;
  ELSE
    SELECT status, currency INTO contribution
      FROM support_contributions WHERE id = NEW.contribution_id;
    IF contribution.status <> 'succeeded' THEN
      RAISE EXCEPTION 'only a succeeded contribution can be refunded' USING ERRCODE = 'check_violation';
    END IF;
    IF contribution.currency <> NEW.currency THEN
      RAISE EXCEPTION 'a refund must be in its contribution''s currency' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER support_refunds_guard BEFORE INSERT OR UPDATE OR DELETE ON support_refunds
  FOR EACH ROW EXECUTE FUNCTION support_refunds_guard();

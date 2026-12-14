-- Simplified three-field application (approved 2026-12-14; proposal in
-- docs/proposals/0003_simplified_application.sql, part b). Additive: keeps
-- given/family name and date of birth as optional columns, drops nothing.
-- Fails and rolls back (rather than inventing data) if a live application
-- lacks an email, or if normalising emails would create a duplicate.
CREATE TABLE "application_access_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "application_access_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "application_access_tokens_hash_length" CHECK (octet_length("application_access_tokens"."token_hash") = 32),
	CONSTRAINT "application_access_tokens_expiry_order" CHECK ("application_access_tokens"."expires_at" > "application_access_tokens"."issued_at")
);
--> statement-breakpoint
ALTER TABLE "applications" DROP CONSTRAINT "applications_details_present";--> statement-breakpoint
ALTER TABLE "applications" DROP CONSTRAINT "applications_redacted_only_when_closed";--> statement-breakpoint
DROP INDEX "applications_one_live_per_phone";--> statement-breakpoint
ALTER TABLE "people" ALTER COLUMN "given_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ALTER COLUMN "family_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "full_name" text;--> statement-breakpoint
-- Existing rows: join the old name parts with one space (nothing split or
-- invented; redacted rows stay empty) and store emails normalised.
UPDATE "applications"
   SET "full_name" = NULLIF(btrim(concat_ws(' ', "given_name", "family_name")), '')
 WHERE "full_name" IS NULL AND "redacted_at" IS NULL;--> statement-breakpoint
UPDATE "applications" SET "email" = lower(btrim("email"))
 WHERE "email" IS NOT NULL AND "email" <> lower(btrim("email"));--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "full_name" text;--> statement-breakpoint
UPDATE "people" SET "full_name" = btrim(concat_ws(' ', "given_name", "family_name"))
 WHERE "full_name" IS NULL;--> statement-breakpoint
ALTER TABLE "people" ALTER COLUMN "full_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "application_access_tokens" ADD CONSTRAINT "application_access_tokens_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_access_tokens_application_idx" ON "application_access_tokens" USING btree ("application_id");--> statement-breakpoint
CREATE UNIQUE INDEX "applications_one_live_per_email" ON "applications" USING btree ("offering_id","email") WHERE "applications"."status" NOT IN ('rejected', 'withdrawn', 'lapsed') AND "applications"."redacted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "applications_offering_phone_idx" ON "applications" USING btree ("offering_id","phone");--> statement-breakpoint
CREATE INDEX "applications_email_idx" ON "applications" USING btree ("email");--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_full_name_length" CHECK ("applications"."full_name" IS NULL OR char_length("applications"."full_name") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_email_normalised" CHECK ("applications"."email" IS NULL OR "applications"."email" = lower(btrim("applications"."email")));--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_details_present" CHECK ("applications"."redacted_at" IS NOT NULL OR ("applications"."full_name" IS NOT NULL AND "applications"."phone" IS NOT NULL AND "applications"."email" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_redacted_only_when_closed" CHECK ("applications"."redacted_at" IS NULL OR "applications"."status" IN ('rejected', 'withdrawn', 'lapsed'));--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_full_name_length" CHECK (char_length("people"."full_name") BETWEEN 1 AND 200);
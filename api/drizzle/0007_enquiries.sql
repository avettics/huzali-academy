-- Partnership and contact enquiries from the public website. Additive:
-- two new enum types and one new table; nothing existing changes.
CREATE TYPE "public"."enquiry_kind" AS ENUM('partnership', 'contact');--> statement-breakpoint
CREATE TYPE "public"."enquiry_status" AS ENUM('new', 'in_progress', 'closed');--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "enquiry_kind" NOT NULL,
	"status" "enquiry_status" DEFAULT 'new' NOT NULL,
	"submission_key" uuid NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"organisation" text,
	"organisation_type" text,
	"message" text NOT NULL,
	"privacy_notice_version" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_changed_at" timestamp with time zone,
	"handled_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiries_submission_key_unique" UNIQUE("submission_key"),
	CONSTRAINT "enquiries_partnership_organisation" CHECK ("enquiries"."kind" <> 'partnership' OR "enquiries"."organisation" IS NOT NULL),
	CONSTRAINT "enquiries_message_length" CHECK (char_length("enquiries"."message") BETWEEN 1 AND 5000)
);
--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_handled_by_admin_id_admin_users_id_fk" FOREIGN KEY ("handled_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "enquiries_status_submitted_idx" ON "enquiries" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "enquiries_kind_status_idx" ON "enquiries" USING btree ("kind","status");
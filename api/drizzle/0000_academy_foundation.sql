CREATE TYPE "public"."class_status" AS ENUM('planned', 'active', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."edition_status" AS ENUM('planned', 'active', 'completed', 'archived');--> statement-breakpoint
CREATE TYPE "public"."fee_definition_status" AS ENUM('active', 'superseded', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."fee_kind" AS ENUM('registration', 'tuition');--> statement-breakpoint
CREATE TYPE "public"."intake_status" AS ENUM('draft', 'published', 'suspended', 'closed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."offering_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."record_status" AS ENUM('active', 'archived');--> statement-breakpoint
CREATE TYPE "public"."admin_invitation_status" AS ENUM('pending', 'accepted', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."admin_status" AS ENUM('active', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."audit_actor_kind" AS ENUM('admin', 'public', 'system');--> statement-breakpoint
CREATE TYPE "public"."obligation_status" AS ENUM('outstanding', 'settled', 'waived', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('mpesa', 'bank_transfer', 'cash', 'card');--> statement-breakpoint
CREATE TYPE "public"."payment_source" AS ENUM('applicant', 'admin');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'confirmed', 'failed', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."application_status" AS ENUM('submitted', 'under_review', 'waitlisted', 'accepted', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."enrollment_status" AS ENUM('pending', 'active', 'deferred', 'withdrawn', 'completed');--> statement-breakpoint
CREATE TABLE "curriculum_modules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"programme_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "curriculum_modules_position_non_negative" CHECK ("curriculum_modules"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "editions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sequence" integer NOT NULL,
	"slug" text NOT NULL,
	"status" "edition_status" DEFAULT 'planned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "editions_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "editions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "editions_sequence_positive" CHECK ("editions"."sequence" > 0),
	CONSTRAINT "editions_slug_format" CHECK ("editions"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "fee_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"intake_id" uuid NOT NULL,
	"offering_id" uuid,
	"kind" "fee_kind" NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) DEFAULT 'KES' NOT NULL,
	"status" "fee_definition_status" DEFAULT 'active' NOT NULL,
	"replaces_id" uuid,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_definitions_amount_non_negative" CHECK ("fee_definitions"."amount_minor" >= 0),
	CONSTRAINT "fee_definitions_currency_format" CHECK ("fee_definitions"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "intake_offerings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"intake_id" uuid NOT NULL,
	"programme_id" uuid NOT NULL,
	"capacity" integer,
	"status" "offering_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intake_offerings_intake_programme_key" UNIQUE("intake_id","programme_id"),
	CONSTRAINT "intake_offerings_id_intake_key" UNIQUE("id","intake_id"),
	CONSTRAINT "intake_offerings_capacity_positive" CHECK ("intake_offerings"."capacity" IS NULL OR "intake_offerings"."capacity" > 0)
);
--> statement-breakpoint
CREATE TABLE "intakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"time_zone" text NOT NULL,
	"enrollment_opens_on" date,
	"enrollment_closes_on" date,
	"capacity" integer,
	"status" "intake_status" DEFAULT 'draft' NOT NULL,
	"status_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intakes_slug_unique" UNIQUE("slug"),
	CONSTRAINT "intakes_slug_format" CHECK ("intakes"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "intakes_capacity_positive" CHECK ("intakes"."capacity" IS NULL OR "intakes"."capacity" > 0),
	CONSTRAINT "intakes_enrollment_window_order" CHECK ("intakes"."enrollment_closes_on" IS NULL OR "intakes"."enrollment_opens_on" IS NULL OR "intakes"."enrollment_closes_on" >= "intakes"."enrollment_opens_on")
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"area" text,
	"city" text NOT NULL,
	"country_code" char(2) DEFAULT 'KE' NOT NULL,
	"address" text,
	"time_zone" text NOT NULL,
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_slug_unique" UNIQUE("slug"),
	CONSTRAINT "locations_slug_format" CHECK ("locations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "programmes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"summary" text,
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "programmes_slug_unique" UNIQUE("slug"),
	CONSTRAINT "programmes_slug_format" CHECK ("programmes"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "training_classes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"name" text NOT NULL,
	"capacity" integer,
	"starts_on" date,
	"ends_on" date,
	"schedule_notes" text,
	"status" "class_status" DEFAULT 'planned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_classes_offering_name_key" UNIQUE("offering_id","name"),
	CONSTRAINT "training_classes_id_offering_key" UNIQUE("id","offering_id"),
	CONSTRAINT "training_classes_capacity_positive" CHECK ("training_classes"."capacity" IS NULL OR "training_classes"."capacity" > 0),
	CONSTRAINT "training_classes_date_order" CHECK ("training_classes"."ends_on" IS NULL OR "training_classes"."starts_on" IS NULL OR "training_classes"."ends_on" >= "training_classes"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "admin_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"permissions" text[] NOT NULL,
	"status" "admin_invitation_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"invited_by_admin_id" uuid,
	"clerk_invitation_id" text,
	"accepted_admin_id" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_invitations_clerk_invitation_id_unique" UNIQUE("clerk_invitation_id"),
	CONSTRAINT "admin_invitations_accepted_has_admin" CHECK (("admin_invitations"."status" = 'accepted') = ("admin_invitations"."accepted_admin_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "admin_permissions" (
	"admin_user_id" uuid NOT NULL,
	"permission" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_permissions_admin_user_id_permission_pk" PRIMARY KEY("admin_user_id","permission")
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"status" "admin_status" DEFAULT 'active' NOT NULL,
	"status_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_clerk_user_id_unique" UNIQUE("clerk_user_id")
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" "audit_actor_kind" DEFAULT 'admin' NOT NULL,
	"actor_admin_id" uuid,
	"actor_email" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "audit_events_admin_actor" CHECK (("audit_events"."actor_kind" = 'admin') = ("audit_events"."actor_admin_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "fee_obligations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"fee_definition_id" uuid NOT NULL,
	"kind" "fee_kind" NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"due_on" date,
	"status" "obligation_status" DEFAULT 'outstanding' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_obligations_application_fee_key" UNIQUE("application_id","fee_definition_id"),
	CONSTRAINT "fee_obligations_amount_non_negative" CHECK ("fee_obligations"."amount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"obligation_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_at" timestamp with time zone,
	CONSTRAINT "payment_allocations_payment_obligation_key" UNIQUE("payment_id","obligation_id"),
	CONSTRAINT "payment_allocations_amount_positive" CHECK ("payment_allocations"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"method" "payment_method" NOT NULL,
	"provider_reference" text,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"source" "payment_source" NOT NULL,
	"received_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"verified_by_admin_id" uuid,
	"recorded_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_positive" CHECK ("payments"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"submission_key" uuid NOT NULL,
	"offering_id" uuid NOT NULL,
	"person_id" uuid,
	"status" "application_status" DEFAULT 'submitted' NOT NULL,
	"given_name" text,
	"family_name" text,
	"email" text,
	"phone" text,
	"date_of_birth" date,
	"privacy_notice_version" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_changed_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"decided_by_admin_id" uuid,
	"redacted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applications_reference_unique" UNIQUE("reference"),
	CONSTRAINT "applications_submission_key_unique" UNIQUE("submission_key"),
	CONSTRAINT "applications_details_present" CHECK ("applications"."redacted_at" IS NOT NULL OR ("applications"."given_name" IS NOT NULL AND "applications"."family_name" IS NOT NULL AND "applications"."phone" IS NOT NULL)),
	CONSTRAINT "applications_redacted_only_when_closed" CHECK ("applications"."redacted_at" IS NULL OR "applications"."status" IN ('rejected', 'withdrawn')),
	CONSTRAINT "applications_accepted_has_person" CHECK ("applications"."status" <> 'accepted' OR "applications"."person_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "enrollments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"offering_id" uuid NOT NULL,
	"training_class_id" uuid,
	"status" "enrollment_status" DEFAULT 'pending' NOT NULL,
	"enrolled_at" timestamp with time zone,
	"status_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enrollments_application_id_unique" UNIQUE("application_id"),
	CONSTRAINT "enrollments_person_offering_key" UNIQUE("person_id","offering_id")
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"email" text,
	"phone" text,
	"date_of_birth" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "operational_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_admin_id" uuid
);
--> statement-breakpoint
CREATE TABLE "rate_limit_buckets" (
	"key" text PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "rate_limit_buckets_count_positive" CHECK ("rate_limit_buckets"."count" > 0)
);
--> statement-breakpoint
ALTER TABLE "curriculum_modules" ADD CONSTRAINT "curriculum_modules_programme_id_programmes_id_fk" FOREIGN KEY ("programme_id") REFERENCES "public"."programmes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_definitions" ADD CONSTRAINT "fee_definitions_intake_id_intakes_id_fk" FOREIGN KEY ("intake_id") REFERENCES "public"."intakes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_definitions" ADD CONSTRAINT "fee_definitions_offering_in_intake_fk" FOREIGN KEY ("offering_id","intake_id") REFERENCES "public"."intake_offerings"("id","intake_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_definitions" ADD CONSTRAINT "fee_definitions_replaces_fk" FOREIGN KEY ("replaces_id") REFERENCES "public"."fee_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_offerings" ADD CONSTRAINT "intake_offerings_intake_id_intakes_id_fk" FOREIGN KEY ("intake_id") REFERENCES "public"."intakes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_offerings" ADD CONSTRAINT "intake_offerings_programme_id_programmes_id_fk" FOREIGN KEY ("programme_id") REFERENCES "public"."programmes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intakes" ADD CONSTRAINT "intakes_edition_id_editions_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."editions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intakes" ADD CONSTRAINT "intakes_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_classes" ADD CONSTRAINT "training_classes_offering_id_intake_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."intake_offerings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_invited_by_admin_id_admin_users_id_fk" FOREIGN KEY ("invited_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_accepted_admin_id_admin_users_id_fk" FOREIGN KEY ("accepted_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_permissions" ADD CONSTRAINT "admin_permissions_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_obligations" ADD CONSTRAINT "fee_obligations_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_obligations" ADD CONSTRAINT "fee_obligations_fee_definition_id_fee_definitions_id_fk" FOREIGN KEY ("fee_definition_id") REFERENCES "public"."fee_definitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_obligation_id_fee_obligations_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."fee_obligations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_verified_by_admin_id_admin_users_id_fk" FOREIGN KEY ("verified_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_admin_id_admin_users_id_fk" FOREIGN KEY ("recorded_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_offering_id_intake_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."intake_offerings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_decided_by_admin_id_admin_users_id_fk" FOREIGN KEY ("decided_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_offering_id_intake_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."intake_offerings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_class_in_offering_fk" FOREIGN KEY ("training_class_id","offering_id") REFERENCES "public"."training_classes"("id","offering_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operational_settings" ADD CONSTRAINT "operational_settings_updated_by_admin_id_admin_users_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "curriculum_modules_programme_position_idx" ON "curriculum_modules" USING btree ("programme_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_definitions_one_active_intake_fee" ON "fee_definitions" USING btree ("intake_id","kind") WHERE "fee_definitions"."status" = 'active' AND "fee_definitions"."offering_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "fee_definitions_one_active_offering_fee" ON "fee_definitions" USING btree ("intake_id","offering_id","kind") WHERE "fee_definitions"."status" = 'active' AND "fee_definitions"."offering_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "intake_offerings_programme_idx" ON "intake_offerings" USING btree ("programme_id");--> statement-breakpoint
CREATE INDEX "intakes_edition_idx" ON "intakes" USING btree ("edition_id");--> statement-breakpoint
CREATE INDEX "intakes_location_idx" ON "intakes" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "intakes_status_idx" ON "intakes" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_invitations_one_pending_per_email" ON "admin_invitations" USING btree (lower("email")) WHERE "admin_invitations"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "audit_events_entity_idx" ON "audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_events_occurred_at_idx" ON "audit_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "fee_obligations_fee_definition_idx" ON "fee_obligations" USING btree ("fee_definition_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_obligation_idx" ON "payment_allocations" USING btree ("obligation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_reference_key" ON "payments" USING btree ("method","provider_reference") WHERE "payments"."provider_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payments_application_idx" ON "payments" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "payments_status_idx" ON "payments" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "applications_one_live_per_phone" ON "applications" USING btree ("offering_id","phone") WHERE "applications"."status" NOT IN ('rejected', 'withdrawn');--> statement-breakpoint
CREATE INDEX "applications_offering_status_idx" ON "applications" USING btree ("offering_id","status");--> statement-breakpoint
CREATE INDEX "applications_person_idx" ON "applications" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "enrollments_offering_status_idx" ON "enrollments" USING btree ("offering_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "people_email_key" ON "people" USING btree (lower("email")) WHERE "people"."email" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "people_phone_idx" ON "people" USING btree ("phone");
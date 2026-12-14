-- =====================================================================
-- PROPOSAL ONLY: migration 0003, simplified three-field application.
-- Not in drizzle/, so the guarded migration script cannot apply it.
-- After approval it becomes drizzle/0003_*.sql (generated from the Drizzle
-- schema, then checked against this file) and is applied only through
-- `npm run db:migrate -- --apply --confirm <db>@<branch-id>`.
--
-- Additive: no applied migration (0000-0002) is edited, no column is
-- dropped and no data is invented. Every current operational table is
-- empty (verified 2026-12-13), but each step is written to be safe on
-- existing rows anyway.
--
-- Must run in TWO migrations: PostgreSQL cannot use a new enum value in the
-- same transaction that adds it, and Drizzle runs each migration file in
-- one transaction.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0003a_application_lapsed_status.sql
-- ---------------------------------------------------------------------
-- An unpaid application whose payment window ended. Frees the applicant to
-- apply again and keeps the record (never deleted).
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'lapsed' AFTER 'withdrawn';


-- ---------------------------------------------------------------------
-- 0003b_simplified_application.sql
-- ---------------------------------------------------------------------

-- 1. Applications: full name as entered; email required.
ALTER TABLE applications ADD COLUMN full_name text;
--> statement-breakpoint
-- Existing rows only (none today): join the old parts with one space.
-- Nothing is split or invented; redacted rows stay empty.
UPDATE applications
   SET full_name = NULLIF(btrim(concat_ws(' ', given_name, family_name)), '')
 WHERE full_name IS NULL AND redacted_at IS NULL;
--> statement-breakpoint
ALTER TABLE applications
  ADD CONSTRAINT applications_full_name_length
  CHECK (full_name IS NULL OR char_length(full_name) BETWEEN 1 AND 200);
--> statement-breakpoint
-- Old rule: given + family name + phone unless redacted.
-- New rule: full name + phone + email unless redacted. given_name,
-- family_name and date_of_birth stay as optional columns for enrolment-time
-- details; the API no longer accepts them at application.
ALTER TABLE applications DROP CONSTRAINT applications_details_present;
--> statement-breakpoint
ALTER TABLE applications
  ADD CONSTRAINT applications_details_present
  CHECK (redacted_at IS NOT NULL
         OR (full_name IS NOT NULL AND phone IS NOT NULL AND email IS NOT NULL))
  NOT VALID;
--> statement-breakpoint
-- Fails, and rolls the migration back, if any live row lacks an email.
-- (None exist; if some ever did, staff would need to add the email first.)
ALTER TABLE applications VALIDATE CONSTRAINT applications_details_present;
--> statement-breakpoint
-- Email is stored normalised by the API (trimmed, lower-case); the check
-- keeps the database honest.
ALTER TABLE applications
  ADD CONSTRAINT applications_email_normalised
  CHECK (email IS NULL OR email = lower(btrim(email)));
--> statement-breakpoint

-- 2. Duplicate rule. Was: one live application per (offering, phone).
-- Phones are shared within families, so a phone no longer blocks another
-- person. Now: one live application per (offering, email).
-- The intake is already covered: intake_offerings is UNIQUE (intake_id,
-- programme_id), so an offering is one programme in one intake. Applying
-- for the same programme in a later intake uses a different offering_id
-- and is allowed, so no separate intake_id column is needed. Email is
-- stored normalised (applications_email_normalised). "Live" means any
-- status except rejected / withdrawn / lapsed, and not redacted.
-- A repeat submission reveals nothing: the API answers exactly as for a
-- new application and sends the access link through recovery.
DROP INDEX applications_one_live_per_phone;
--> statement-breakpoint
CREATE UNIQUE INDEX applications_one_live_per_email
  ON applications (offering_id, email)
  WHERE status NOT IN ('rejected', 'withdrawn', 'lapsed') AND redacted_at IS NULL;
--> statement-breakpoint
-- Staff can see other applications sharing a phone (no automatic merging).
CREATE INDEX applications_offering_phone_idx ON applications (offering_id, phone);
--> statement-breakpoint
CREATE INDEX applications_email_idx ON applications (email);
--> statement-breakpoint

-- 3. People: a student's name may be known only as a full name.
ALTER TABLE people ADD COLUMN full_name text;
--> statement-breakpoint
UPDATE people
   SET full_name = btrim(concat_ws(' ', given_name, family_name))
 WHERE full_name IS NULL;
--> statement-breakpoint
ALTER TABLE people ALTER COLUMN full_name SET NOT NULL;
--> statement-breakpoint
ALTER TABLE people ALTER COLUMN given_name DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE people ALTER COLUMN family_name DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE people
  ADD CONSTRAINT people_full_name_length CHECK (char_length(full_name) BETWEEN 1 AND 200);
--> statement-breakpoint

-- 4. Applicant access tokens: resume, payment status and receipt without
-- an account. Only a SHA-256 hash is stored; the token itself is shown once
-- (and, once a mail provider exists, sent by email as a link with the token
-- in the URL fragment, which browsers do not send to servers or analytics).
CREATE TABLE application_access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE RESTRICT,
  token_hash bytea NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT application_access_tokens_hash_length CHECK (octet_length(token_hash) = 32),
  CONSTRAINT application_access_tokens_expiry_order CHECK (expires_at > issued_at)
);
--> statement-breakpoint
CREATE INDEX application_access_tokens_application_idx
  ON application_access_tokens (application_id);

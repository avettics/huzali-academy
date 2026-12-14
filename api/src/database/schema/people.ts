import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { intakeOfferings, trainingClasses } from "@/database/schema/academy";
import { adminUsers } from "@/database/schema/admin";
import { bytes, timestamps } from "@/database/schema/common";

export const applicationStatus = pgEnum("application_status", [
  "submitted",
  "under_review",
  "waitlisted",
  "accepted",
  "rejected",
  "withdrawn",
  /* Unpaid when its payment window ended: kept on record, frees the applicant to apply again. */
  "lapsed",
]);
export const enrollmentStatus = pgEnum("enrollment_status", [
  "pending",
  "active",
  "deferred",
  "withdrawn",
  "completed",
]);

/*
 * Applicants and students. Personal data: read only through server services
 * that check permissions, and never sent to public pages.
 */
export const people = pgTable(
  "people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /* As the person writes it; never split into parts automatically. */
    fullName: text("full_name").notNull(),
    /* Optional structured parts, collected at enrolment if ever needed. */
    givenName: text("given_name"),
    familyName: text("family_name"),
    email: text("email"),
    phone: text("phone"),
    dateOfBirth: date("date_of_birth", { mode: "string" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("people_email_key")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.email} IS NOT NULL`),
    index("people_phone_idx").on(t.phone),
    check("people_full_name_length", sql`char_length(${t.fullName}) BETWEEN 1 AND 200`),
  ],
);

/*
 * An application as the applicant submitted it. The applicant's details live
 * here, not in `people`: a public, unauthenticated submission must never
 * change an existing person's record. Accepting an application links it to a
 * person (found by email or created) under an administrator's control.
 * Personal fields become null when the record is redacted under the
 * retention policy.
 */
export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    /* Client-generated key that makes a repeated submission a no-op. */
    submissionKey: uuid("submission_key").notNull().unique(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => intakeOfferings.id, { onDelete: "restrict" }),
    personId: uuid("person_id").references(() => people.id, {
      onDelete: "restrict",
    }),
    status: applicationStatus("status").notNull().default("submitted"),
    /* As entered. Required with phone and email until redacted. */
    fullName: text("full_name"),
    /* Legacy optional parts; the public form no longer collects them. */
    givenName: text("given_name"),
    familyName: text("family_name"),
    /* Stored normalised: trimmed, lower-case. */
    email: text("email"),
    /* E.164, e.g. +254712345678. */
    phone: text("phone"),
    dateOfBirth: date("date_of_birth", { mode: "string" }),
    privacyNoticeVersion: text("privacy_notice_version").notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedByAdminId: uuid("decided_by_admin_id").references(() => adminUsers.id, {
      onDelete: "restrict",
    }),
    redactedAt: timestamp("redacted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    /*
     * One live application per email per programme offering. An offering is
     * one programme in one intake, so later intakes are unaffected. Phones
     * may be shared (families), so they only get an index for staff review.
     */
    uniqueIndex("applications_one_live_per_email")
      .on(t.offeringId, t.email)
      .where(
        sql`${t.status} NOT IN ('rejected', 'withdrawn', 'lapsed') AND ${t.redactedAt} IS NULL`,
      ),
    index("applications_offering_phone_idx").on(t.offeringId, t.phone),
    index("applications_email_idx").on(t.email),
    index("applications_offering_status_idx").on(t.offeringId, t.status),
    index("applications_person_idx").on(t.personId),
    check(
      "applications_details_present",
      sql`${t.redactedAt} IS NOT NULL OR (${t.fullName} IS NOT NULL AND ${t.phone} IS NOT NULL AND ${t.email} IS NOT NULL)`,
    ),
    check(
      "applications_full_name_length",
      sql`${t.fullName} IS NULL OR char_length(${t.fullName}) BETWEEN 1 AND 200`,
    ),
    check(
      "applications_email_normalised",
      sql`${t.email} IS NULL OR ${t.email} = lower(btrim(${t.email}))`,
    ),
    check(
      "applications_redacted_only_when_closed",
      sql`${t.redactedAt} IS NULL OR ${t.status} IN ('rejected', 'withdrawn', 'lapsed')`,
    ),
    check(
      "applications_accepted_has_person",
      sql`${t.status} <> 'accepted' OR ${t.personId} IS NOT NULL`,
    ),
  ],
);

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .unique()
      .references(() => applications.id, { onDelete: "restrict" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => intakeOfferings.id, { onDelete: "restrict" }),
    trainingClassId: uuid("training_class_id"),
    status: enrollmentStatus("status").notNull().default("pending"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("enrollments_person_offering_key").on(t.personId, t.offeringId),
    /* A student's class must belong to the programme offering they joined. */
    foreignKey({
      name: "enrollments_class_in_offering_fk",
      columns: [t.trainingClassId, t.offeringId],
      foreignColumns: [trainingClasses.id, trainingClasses.offeringId],
    }).onDelete("restrict"),
    index("enrollments_offering_status_idx").on(t.offeringId, t.status),
  ],
);

/*
 * Lets an applicant without an account return to their application (status,
 * payment, receipt). Only the SHA-256 hash of the 256-bit token is stored;
 * the token itself is shown once and travels in URL fragments, never paths
 * or query strings. A reference number alone grants nothing.
 */
export const applicationAccessTokens = pgTable(
  "application_access_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    tokenHash: bytes("token_hash").notNull().unique(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("application_access_tokens_application_idx").on(t.applicationId),
    check("application_access_tokens_hash_length", sql`octet_length(${t.tokenHash}) = 32`),
    check("application_access_tokens_expiry_order", sql`${t.expiresAt} > ${t.issuedAt}`),
  ],
);

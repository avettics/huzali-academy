import { sql } from "drizzle-orm";
import {
  bigint,
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { SLUG_PATTERN, timestamps } from "@/database/schema/common";

export const recordStatus = pgEnum("record_status", ["active", "archived"]);
export const editionStatus = pgEnum("edition_status", [
  "planned",
  "active",
  "completed",
  "archived",
]);
export const intakeStatus = pgEnum("intake_status", [
  "draft",
  "published",
  "suspended",
  "closed",
  "cancelled",
]);
export const offeringStatus = pgEnum("offering_status", ["open", "closed"]);
export const classStatus = pgEnum("class_status", ["planned", "active", "completed", "cancelled"]);
export const feeKind = pgEnum("fee_kind", ["registration", "tuition"]);
export const feeDefinitionStatus = pgEnum("fee_definition_status", [
  "active",
  "superseded",
  "withdrawn",
]);

/* Training locations. The time zone is the default for new intakes there. */
export const locations = pgTable(
  "locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    area: text("area"),
    city: text("city").notNull(),
    countryCode: char("country_code", { length: 2 }).notNull().default("KE"),
    address: text("address"),
    timeZone: text("time_zone").notNull(),
    status: recordStatus("status").notNull().default("active"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [check("locations_slug_format", sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`)],
);

export const programmes = pgTable(
  "programmes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    summary: text("summary"),
    status: recordStatus("status").notNull().default("active"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [check("programmes_slug_format", sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`)],
);

export const curriculumModules = pgTable(
  "curriculum_modules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programmeId: uuid("programme_id")
      .notNull()
      .references(() => programmes.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    position: integer("position").notNull(),
    ...timestamps,
  },
  (t) => [
    index("curriculum_modules_programme_position_idx").on(t.programmeId, t.position),
    check("curriculum_modules_position_non_negative", sql`${t.position} >= 0`),
  ],
);

/* An Academy edition, such as "3rd Edition". */
export const editions = pgTable(
  "editions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    sequence: integer("sequence").notNull().unique(),
    slug: text("slug").notNull().unique(),
    status: editionStatus("status").notNull().default("planned"),
    ...timestamps,
  },
  (t) => [
    check("editions_sequence_positive", sql`${t.sequence} > 0`),
    check("editions_slug_format", sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`),
  ],
);

/*
 * An intake of an edition at a location. Enrollment dates are local calendar
 * dates in the intake's time zone; the closing date is inclusive.
 */
export const intakes = pgTable(
  "intakes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    editionId: uuid("edition_id")
      .notNull()
      .references(() => editions.id, { onDelete: "restrict" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    timeZone: text("time_zone").notNull(),
    enrollmentOpensOn: date("enrollment_opens_on", { mode: "string" }),
    enrollmentClosesOn: date("enrollment_closes_on", { mode: "string" }),
    capacity: integer("capacity"),
    status: intakeStatus("status").notNull().default("draft"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("intakes_edition_idx").on(t.editionId),
    index("intakes_location_idx").on(t.locationId),
    index("intakes_status_idx").on(t.status),
    check("intakes_slug_format", sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`),
    check("intakes_capacity_positive", sql`${t.capacity} IS NULL OR ${t.capacity} > 0`),
    check(
      "intakes_enrollment_window_order",
      sql`${t.enrollmentClosesOn} IS NULL OR ${t.enrollmentOpensOn} IS NULL OR ${t.enrollmentClosesOn} >= ${t.enrollmentOpensOn}`,
    ),
  ],
);

/* A programme offered in a particular intake. */
export const intakeOfferings = pgTable(
  "intake_offerings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    intakeId: uuid("intake_id")
      .notNull()
      .references(() => intakes.id, { onDelete: "restrict" }),
    programmeId: uuid("programme_id")
      .notNull()
      .references(() => programmes.id, { onDelete: "restrict" }),
    capacity: integer("capacity"),
    status: offeringStatus("status").notNull().default("open"),
    ...timestamps,
  },
  (t) => [
    unique("intake_offerings_intake_programme_key").on(t.intakeId, t.programmeId),
    unique("intake_offerings_id_intake_key").on(t.id, t.intakeId),
    index("intake_offerings_programme_idx").on(t.programmeId),
    check("intake_offerings_capacity_positive", sql`${t.capacity} IS NULL OR ${t.capacity} > 0`),
  ],
);

export const trainingClasses = pgTable(
  "training_classes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => intakeOfferings.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    capacity: integer("capacity"),
    startsOn: date("starts_on", { mode: "string" }),
    endsOn: date("ends_on", { mode: "string" }),
    scheduleNotes: text("schedule_notes"),
    status: classStatus("status").notNull().default("planned"),
    ...timestamps,
  },
  (t) => [
    unique("training_classes_offering_name_key").on(t.offeringId, t.name),
    unique("training_classes_id_offering_key").on(t.id, t.offeringId),
    check("training_classes_capacity_positive", sql`${t.capacity} IS NULL OR ${t.capacity} > 0`),
    check(
      "training_classes_date_order",
      sql`${t.endsOn} IS NULL OR ${t.startsOn} IS NULL OR ${t.endsOn} >= ${t.startsOn}`,
    ),
  ],
);

/*
 * A fee for an intake, or for one programme offering within it. Amounts are
 * integer minor units (cents). A change never edits an active fee: it is
 * superseded by a new row, so obligations keep pointing at what was charged.
 * A fee kind with no active row is "not yet determined".
 */
export const feeDefinitions = pgTable(
  "fee_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    intakeId: uuid("intake_id")
      .notNull()
      .references(() => intakes.id, { onDelete: "restrict" }),
    offeringId: uuid("offering_id"),
    kind: feeKind("kind").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: char("currency", { length: 3 }).notNull().default("KES"),
    status: feeDefinitionStatus("status").notNull().default("active"),
    replacesId: uuid("replaces_id"),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "fee_definitions_offering_in_intake_fk",
      columns: [t.offeringId, t.intakeId],
      foreignColumns: [intakeOfferings.id, intakeOfferings.intakeId],
    }).onDelete("restrict"),
    foreignKey({
      name: "fee_definitions_replaces_fk",
      columns: [t.replacesId],
      foreignColumns: [t.id],
    }),
    uniqueIndex("fee_definitions_one_active_intake_fee")
      .on(t.intakeId, t.kind)
      .where(sql`${t.status} = 'active' AND ${t.offeringId} IS NULL`),
    uniqueIndex("fee_definitions_one_active_offering_fee")
      .on(t.intakeId, t.offeringId, t.kind)
      .where(sql`${t.status} = 'active' AND ${t.offeringId} IS NOT NULL`),
    check("fee_definitions_amount_non_negative", sql`${t.amountMinor} >= 0`),
    check("fee_definitions_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

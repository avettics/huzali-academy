import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

import { applications, feeObligations, payments, people } from "@/database/schema";
import type { Database } from "@/database/types";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";

/* Rules PostgreSQL enforces itself, whatever code writes to it. */
describe("database integrity", () => {
  let db: Database;
  let client: PGlite;
  let ids: {
    person: string;
    obligation: string;
    fee: string;
    application: string;
  };

  const rejects = (sql: string, params: unknown[] = []) =>
    expect(client.query(sql, params)).rejects.toThrow();

  beforeAll(async () => {
    ({ db, client } = await createTestDatabase());
    const ctx = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(ctx);
    const [person] = await db.insert(people).values({ fullName: "A B" }).returning();
    const [application] = await db
      .insert(applications)
      .values({
        reference: "HZ-1",
        submissionKey: randomUUID(),
        personId: person.id,
        offeringId: setup.offering.id,
        fullName: "A B",
        email: "a@example.test",
        phone: "+254700000001",
        privacyNoticeVersion: "test",
        consentedAt: new Date(),
      })
      .returning();
    const [obligation] = await db
      .insert(feeObligations)
      .values({
        applicationId: application.id,
        feeDefinitionId: setup.registrationFee.id,
        kind: "registration",
        amountMinor: setup.registrationFee.amountMinor,
        currency: "KES",
      })
      .returning();
    ids = {
      person: person.id,
      obligation: obligation.id,
      fee: setup.registrationFee.id,
      application: application.id,
    };
  });

  it("fee obligations keep their amount, currency, kind and links", async () => {
    await rejects("update fee_obligations set amount_minor = 1 where id = $1", [ids.obligation]);
    await rejects("update fee_obligations set currency = 'USD' where id = $1", [ids.obligation]);
    await rejects("delete from fee_obligations where id = $1", [ids.obligation]);
    await client.query("update fee_obligations set status = 'waived' where id = $1", [
      ids.obligation,
    ]);
    await client.query("update fee_obligations set status = 'outstanding' where id = $1", [
      ids.obligation,
    ]);
  });

  it("an obligation must match its fee's kind and currency", async () => {
    await rejects(
      "insert into fee_obligations (application_id, fee_definition_id, kind, amount_minor, currency) values ($1, $2, 'tuition', 1, 'KES')",
      [ids.application, ids.fee],
    );
  });

  it("fee definitions cannot be edited in place or revived", async () => {
    await rejects("update fee_definitions set amount_minor = 1 where id = $1", [ids.fee]);
    await rejects("delete from fee_definitions where id = $1", [ids.fee]);
    await client.query(
      "update fee_definitions set status = 'superseded', ended_at = now() where id = $1",
      [ids.fee],
    );
    await rejects("update fee_definitions set status = 'active' where id = $1", [ids.fee]);
  });

  it("the audit log is append-only", async () => {
    await rejects("update audit_events set action = 'x'");
    await rejects("delete from audit_events");
    await rejects("truncate audit_events");
  });

  it("payments cannot be over-allocated or mixed across currencies", async () => {
    const [payment] = await db
      .insert(payments)
      .values({
        applicationId: ids.application,
        source: "admin",
        amountMinor: 600_000,
        currency: "KES",
        method: "mpesa",
        providerReference: "QAB123",
        status: "confirmed",
      })
      .returning();
    const allocate = (amount: number, paymentId = payment.id) =>
      client.query(
        "insert into payment_allocations (payment_id, obligation_id, amount_minor) values ($1, $2, $3)",
        [paymentId, ids.obligation, amount],
      );
    await allocate(500_000);
    await expect(allocate(200_000)).rejects.toThrow(); // payment has only 100,000 left (also a duplicate pair)

    const [second] = await db
      .insert(payments)
      .values({
        applicationId: ids.application,
        source: "admin",
        amountMinor: 900_000,
        currency: "KES",
        method: "cash",
        status: "confirmed",
      })
      .returning();
    await expect(allocate(499_901, second.id)).rejects.toThrow(); // obligation has only 499,900 left
    await allocate(499_900, second.id);

    const [dollars] = await db
      .insert(payments)
      .values({
        applicationId: ids.application,
        source: "admin",
        amountMinor: 10,
        currency: "USD",
        method: "card",
        status: "confirmed",
      })
      .returning();
    await expect(allocate(1, dollars.id)).rejects.toThrow();

    const [pending] = await db
      .insert(payments)
      .values({
        applicationId: ids.application,
        source: "admin",
        amountMinor: 10,
        currency: "KES",
        method: "card",
      })
      .returning();
    await expect(allocate(1, pending.id)).rejects.toThrow();

    await rejects("update payment_allocations set amount_minor = 1");
    await rejects("update payments set amount_minor = 1 where id = $1", [payment.id]);
    await expect(
      db.insert(payments).values({
        applicationId: ids.application,
        source: "admin",
        amountMinor: 5,
        currency: "KES",
        method: "mpesa",
        providerReference: "QAB123",
      }),
    ).rejects.toThrow(); // the same M-Pesa code twice
  });

  it("allows one live application per email and programme, and shared phones", async () => {
    const copy = (reference: string, email = "a@example.test") =>
      client.query(
        `insert into applications (reference, submission_key, offering_id, full_name, email, phone, privacy_notice_version, consented_at)
         select $2, gen_random_uuid(), offering_id, full_name, $3, phone, privacy_notice_version, consented_at
         from applications where id = $1`,
        [ids.application, reference, email],
      );
    await expect(copy("HZ-2")).rejects.toThrow(/applications_one_live_per_email/);
    await copy("HZ-2B", "b@example.test"); // same phone, another person: allowed
    await client.query("update applications set status = 'withdrawn' where id = $1", [
      ids.application,
    ]);
    await copy("HZ-3"); // allowed once the first is closed
    // ...and the first cannot be reopened while the new one is live.
    await rejects("update applications set status = 'submitted' where id = $1", [ids.application]);
    await client.query("update applications set status = 'lapsed' where reference = 'HZ-3'");
    await copy("HZ-4"); // a lapsed application frees the email too
    await client.query(
      "update applications set status = 'withdrawn' where reference in ('HZ-4', 'HZ-2B')",
    );
    await client.query("update applications set status = 'submitted' where id = $1", [
      ids.application,
    ]);
  });

  it("requires full name, phone and a normalised email on live applications", async () => {
    const insert = (columns: Record<string, unknown>) => {
      const values = {
        reference: `HZ-X${Math.random().toString(36).slice(2, 8)}`,
        offering_id: null as unknown,
        full_name: "Someone",
        email: `x${Math.random().toString(36).slice(2, 8)}@example.test`,
        phone: "+254700000009",
        ...columns,
      };
      return client.query(
        `insert into applications (reference, submission_key, offering_id, full_name, email, phone, privacy_notice_version, consented_at)
         select $1, gen_random_uuid(), offering_id, $2, $3, $4, 'test', now() from applications where id = $5`,
        [values.reference, values.full_name, values.email, values.phone, ids.application],
      );
    };
    await expect(insert({ email: null })).rejects.toThrow(/applications_details_present/);
    await expect(insert({ full_name: null })).rejects.toThrow(/applications_details_present/);
    await expect(insert({ phone: null })).rejects.toThrow(/applications_details_present/);
    await expect(insert({ full_name: "" })).rejects.toThrow(/applications_full_name_length/);
    await expect(insert({ email: "Upper@example.test" })).rejects.toThrow(
      /applications_email_normalised/,
    );
    await expect(insert({ email: " x@example.test" })).rejects.toThrow(
      /applications_email_normalised/,
    );
    // Lapsed applications may be redacted, like rejected and withdrawn ones.
    await insert({ reference: "HZ-LAPSE", email: "lapse@example.test" });
    await rejects(
      "update applications set full_name = null, email = null, phone = null, redacted_at = now() where reference = 'HZ-LAPSE'",
    );
    await client.query(
      "update applications set status = 'lapsed', full_name = null, email = null, phone = null, redacted_at = now() where reference = 'HZ-LAPSE'",
    );
  });

  it("people need a full name; structured name parts are optional", async () => {
    await client.query("insert into people (full_name) values ('Only Full Name')");
    await rejects("insert into people (given_name, family_name) values ('A', 'B')");
    await rejects("insert into people (full_name) values ('')");
  });

  it("stores access tokens only as 32-byte hashes with an expiry after issue", async () => {
    const insert = (hashHex: string, expires = "now() + interval '1 day'") =>
      client.query(
        `insert into application_access_tokens (application_id, token_hash, expires_at) values ($1, decode($2, 'hex'), ${expires})`,
        [ids.application, hashHex],
      );
    await insert("11".repeat(32));
    await expect(insert("22".repeat(16))).rejects.toThrow(/hash_length/);
    await expect(insert("11".repeat(32))).rejects.toThrow(); // unique
    await expect(insert("33".repeat(32), "now() - interval '1 day'")).rejects.toThrow(
      /expiry_order/,
    );
  });

  it("allocations are never deleted, are reversed at most once, and stay within one application", async () => {
    const [payment] = await db
      .insert(payments)
      .values({
        applicationId: ids.application,
        source: "admin",
        amountMinor: 1,
        currency: "KES",
        method: "cash",
        status: "confirmed",
      })
      .returning();
    const { rows } = await client.query<{ id: string }>(
      "select id from payment_allocations where reversed_at is null limit 1",
    );
    const allocation = rows[0].id;
    await rejects("delete from payment_allocations where id = $1", [allocation]);
    await client.query("update payment_allocations set reversed_at = now() where id = $1", [
      allocation,
    ]);
    await rejects("update payment_allocations set reversed_at = now() where id = $1", [allocation]);
    await rejects("update payment_allocations set reversed_at = null where id = $1", [allocation]);

    // A payment for one application cannot settle another's fees.
    const { rows: other } = await client.query<{ id: string }>(
      `insert into applications (reference, submission_key, offering_id, full_name, email, phone, privacy_notice_version, consented_at)
       select 'HZ-OTHER', gen_random_uuid(), offering_id, 'C D', 'other@example.test', '+254700000099', 'test', now() from applications where id = $1
       returning id`,
      [ids.application],
    );
    const [foreign] = await db
      .insert(payments)
      .values({
        applicationId: other[0].id,
        source: "admin",
        amountMinor: 1,
        currency: "KES",
        method: "cash",
        status: "confirmed",
      })
      .returning();
    await expect(
      client.query(
        "insert into payment_allocations (payment_id, obligation_id, amount_minor) values ($1, $2, 1)",
        [foreign.id, ids.obligation],
      ),
    ).rejects.toThrow(/own application/);
    expect(payment.id).toBeDefined();
  });

  it("audit events name an administrator exactly when an administrator acted", async () => {
    await rejects(
      "insert into audit_events (actor_kind, action, entity_type) values ('admin', 'x', 'y')",
    );
    await rejects(
      "insert into audit_events (actor_kind, actor_admin_id, action, entity_type) values ('public', gen_random_uuid(), 'x', 'y')",
    );
  });
});

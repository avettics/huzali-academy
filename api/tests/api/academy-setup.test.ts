import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { call, createTestApp, sessionToken } from "../support/app";

/*
 * Academy setup over HTTP, as the admin dashboard uses it. Every typed
 * endpoint is called at least once, so the response contracts the
 * frontend's types are generated from are checked against real responses
 * (outside production, a mismatch is a 500; see src/http/route.ts).
 */
describe("Academy setup endpoints", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let token: string;
  const admin = (
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    payload?: unknown,
  ) => call(t.app, { method, url: `/v1/admin/academy${url}`, token, payload: payload as never });
  const ok = (response: Awaited<ReturnType<typeof call>>, status = 200) => {
    expect(response.status, JSON.stringify(response.body)).toBe(status);
    return response.body?.data;
  };

  beforeAll(async () => {
    t = await createTestApp();
    token = sessionToken((await signInAdmin(t.db, ALL_PERMISSIONS)).clerkUserId);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it("manages locations", async () => {
    const created = ok(
      await admin("POST", "/locations", {
        name: "Test Centre",
        slug: "test-centre",
        city: "Nairobi",
        timeZone: "Africa/Nairobi",
      }),
      201,
    );
    expect(created).toMatchObject({ countryCode: "KE", status: "active", area: null });
    const updated = ok(await admin("PATCH", `/locations/${created.id}`, { area: "Test Area" }));
    expect(updated.area).toBe("Test Area");
    const duplicate = await admin("POST", "/locations", {
      name: "Another Centre",
      slug: "test-centre",
      city: "Nairobi",
      timeZone: "Africa/Nairobi",
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body!.error.details.issues).toEqual([
      { path: "slug", message: "Another location already uses this slug." },
    ]);
    expect(ok(await admin("GET", "/locations"))).toHaveLength(1);
    const archived = ok(await admin("POST", `/locations/${created.id}/archive`));
    expect(archived.status).toBe("archived");
    expect(archived.archivedAt).toEqual(expect.any(String));
  });

  it("manages programmes and their curriculum", async () => {
    const programme = ok(
      await admin("POST", "/programmes", { name: "Test Programme", slug: "test-programme" }),
      201,
    );
    const first = ok(
      await admin("POST", `/programmes/${programme.id}/curriculum`, { title: "Module one" }),
      201,
    );
    const second = ok(
      await admin("POST", `/programmes/${programme.id}/curriculum`, {
        title: "Module two",
        description: "Second",
      }),
      201,
    );
    ok(await admin("PATCH", `/curriculum/${first.id}`, { title: "Module 1" }));
    ok(
      await admin("PUT", `/programmes/${programme.id}/curriculum/order`, {
        moduleIds: [second.id, first.id],
      }),
    );
    const detail = ok(await admin("GET", `/programmes/${programme.id}`));
    expect(detail.modules.map((m: { title: string }) => m.title)).toEqual([
      "Module two",
      "Module 1",
    ]);
    ok(await admin("PATCH", `/programmes/${programme.id}`, { summary: "A summary." }));
    expect(ok(await admin("GET", "/programmes"))[0].summary).toBe("A summary.");
  });

  it("manages editions, intakes, offerings, fees and classes", async () => {
    const location = ok(
      await admin("POST", "/locations", {
        name: "Second Centre",
        slug: "second-centre",
        city: "Nairobi",
        timeZone: "Africa/Nairobi",
      }),
      201,
    );
    const edition = ok(
      await admin("POST", "/editions", { name: "Test Edition", slug: "test-edition", sequence: 1 }),
      201,
    );
    ok(await admin("PATCH", `/editions/${edition.id}`, { name: "Test Edition One" }));
    expect(
      ok(await admin("POST", `/editions/${edition.id}/status`, { status: "active" })).status,
    ).toBe("active");
    expect(ok(await admin("GET", "/editions"))[0].name).toBe("Test Edition One");

    const intake = ok(
      await admin("POST", "/intakes", {
        editionId: edition.id,
        locationId: location.id,
        name: "Test Intake",
        slug: "test-intake",
      }),
      201,
    );
    expect(intake).toMatchObject({
      status: "draft",
      enrollmentOpensOn: null,
      timeZone: "Africa/Nairobi",
    });
    expect(ok(await admin("GET", `/intakes/${intake.id}`)).publishProblems).toEqual([
      "Set both enrollment dates.",
      "Offer at least one open, active programme.",
    ]);
    ok(
      await admin("PATCH", `/intakes/${intake.id}`, {
        enrollmentOpensOn: "2030-01-01",
        enrollmentClosesOn: "2030-01-31",
      }),
    );
    const [programme] = ok(await admin("GET", "/programmes"));
    const offering = ok(
      await admin("POST", `/intakes/${intake.id}/offerings`, { programmeId: programme.id }),
      201,
    );
    ok(
      await admin("POST", "/fees", { intakeId: intake.id, kind: "registration", amount: "100" }),
      201,
    );
    const trainingClass = ok(
      await admin("POST", `/offerings/${offering.id}/classes`, {
        name: "Class A",
        startsOn: "2030-02-01",
      }),
      201,
    );
    ok(await admin("PATCH", `/classes/${trainingClass.id}`, { scheduleNotes: "Notes" }));

    const draft = ok(await admin("GET", `/intakes/${intake.id}`));
    expect(draft.allowedTransitions).toEqual(["published", "cancelled"]);
    expect(draft.publishProblems).toEqual([]);
    const detail = draft;
    expect(detail.intake).toMatchObject({
      enrollmentOpensOn: "2030-01-01",
      enrollmentClosesOn: "2030-01-31",
    });
    expect(detail.offerings).toHaveLength(1);
    expect(detail.offerings[0]).toMatchObject({ programmeName: "Test Programme", placesTaken: 0 });
    expect(detail.offerings[0].classes).toEqual([
      expect.objectContaining({ name: "Class A", startsOn: "2030-02-01", scheduleNotes: "Notes" }),
    ]);
    expect(detail.fees).toEqual([
      expect.objectContaining({
        kind: "registration",
        amountMinor: 10_000,
        currency: "KES",
        offeringId: null,
      }),
    ]);
    expect(ok(await admin("GET", "/intakes"))[0]).toMatchObject({
      name: "Test Intake",
      edition: { name: "Test Edition One" },
      location: { name: "Second Centre" },
    });
  });

  it("lists administrators and invitations in their documented shape", async () => {
    const platform = (method: "GET" | "POST", url: string, payload?: unknown) =>
      call(t.app, { method, url: `/v1/admin${url}`, token, payload: payload as never });
    const admins = ok(await platform("GET", "/users"));
    expect(admins).toHaveLength(1);
    expect(admins[0].status).toBe("active");
    ok(
      await platform("POST", "/invitations", {
        email: "staff@example.test",
        displayName: "Staff Member",
        permissions: ["academy.applications.read"],
      }),
      201,
    );
    const invitations = ok(await platform("GET", "/invitations"));
    expect(invitations[0]).toMatchObject({ email: "staff@example.test", status: "pending" });
  });
});

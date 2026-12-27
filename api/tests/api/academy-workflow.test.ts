import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { call, createTestApp, sessionToken } from "../support/app";
import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { FakePaystack } from "../support/paystack";

/*
 * The Academy workflow end to end over HTTP, exactly as the two frontends
 * will drive it: an administrator configures and publishes an intake, an
 * applicant applies with three details and no account, returns with their
 * access token, and the administrator accepts and enrols. Values are test
 * data. Paystack is MOCKED (FakePaystack): the real client, routes and
 * webhook signature checks run, but no request leaves the process.
 */
const NOTICE = "test-notice-v1";

describe("Academy workflow over HTTP", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let token: string;
  const ids: Record<string, string> = {};
  const fake = new FakePaystack();

  const admin = (
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    payload?: unknown,
    headers?: Record<string, string>,
  ) => call(t.app, { method, url: `/v1/admin${url}`, token, payload: payload as never, headers });
  const pub = (
    method: "GET" | "POST",
    url: string,
    payload?: unknown,
    ip = "203.0.113.10",
    headers?: Record<string, string>,
  ) =>
    call(t.app, {
      method,
      url: `/v1/public/academy${url}`,
      payload: payload as never,
      remoteAddress: ip,
      headers,
    });
  const own = (accessToken: string, ip = "203.0.113.10") =>
    pub("GET", "/applications/current", undefined, ip, { authorization: `Bearer ${accessToken}` });
  const created = (response: Awaited<ReturnType<typeof call>>) => {
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body!.data;
  };

  beforeAll(async () => {
    // 20 December 2026, inside the Eastleigh enrolment window. Only Date is faked.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    t = await createTestApp({ paystack: fake.client() });
    token = sessionToken((await signInAdmin(t.db, ALL_PERMISSIONS)).clerkUserId);
  });
  afterAll(async () => {
    await t.app.close();
    vi.useRealTimers();
  });

  it("configures and publishes an intake through the admin API", async () => {
    ids.location = created(
      await admin("POST", "/academy/locations", {
        name: "Eastleigh",
        slug: "eastleigh",
        area: "Eastleigh",
        city: "Nairobi",
        timeZone: "Africa/Nairobi",
      }),
    ).id;
    ids.edition = created(
      await admin("POST", "/academy/editions", {
        name: "3rd Edition",
        slug: "3rd-edition",
        sequence: 3,
      }),
    ).id;
    ids.intake = created(
      await admin("POST", "/academy/intakes", {
        editionId: ids.edition,
        locationId: ids.location,
        name: "Eastleigh Intake",
        slug: "eastleigh-intake",
        enrollmentOpensOn: "2026-12-14",
        enrollmentClosesOn: "2027-01-31",
      }),
    ).id;
    ids.programme = created(
      await admin("POST", "/academy/programmes", {
        name: "Test Programme",
        slug: "test-programme",
      }),
    ).id;
    ids.offering = created(
      await admin("POST", `/academy/intakes/${ids.intake}/offerings`, {
        programmeId: ids.programme,
      }),
    ).id;
    created(
      await admin("POST", "/academy/fees", {
        intakeId: ids.intake,
        kind: "registration",
        amount: "9,999",
      }),
    );
    ids.class = created(
      await admin("POST", `/academy/offerings/${ids.offering}/classes`, { name: "Test Class" }),
    ).id;

    expect((await pub("GET", "/intakes")).body!.data).toEqual([]); // drafts are private
    const published = await admin("POST", `/academy/intakes/${ids.intake}/transitions`, {
      status: "published",
    });
    expect(published.status, JSON.stringify(published.body)).toBe(200);

    const list = await pub("GET", "/intakes");
    expect(list.headers["cache-control"]).toBe("no-store");
    expect(list.body!.data).toHaveLength(1);
    expect(list.body!.data[0]).toMatchObject({
      slug: "eastleigh-intake",
      applications: { opensOn: "2026-12-14", closesOn: "2027-01-31" },
    });
    expect(JSON.stringify(list.body)).not.toMatch(/capacity/i);
    expect((await pub("GET", "/intakes/eastleigh-intake")).status).toBe(200);
    const programmes = await pub("GET", "/programmes");
    expect(programmes.body!.data).toEqual([
      {
        slug: "test-programme",
        name: "Test Programme",
        summary: null,
        intakes: [{ slug: "eastleigh-intake", name: "Eastleigh Intake" }],
      },
    ]);
    expect((await admin("GET", "/academy/programmes")).body!.data).toHaveLength(1);
    expect((await admin("GET", "/academy/intakes")).body!.data[0]).toMatchObject({
      slug: "eastleigh-intake",
      status: "published",
      edition: { name: "3rd Edition" },
    });
    expect((await pub("GET", "/intakes/no-such-intake")).body!.error.code).toBe("not_found");
  });

  it("refuses applications until a privacy notice is configured in settings", async () => {
    const form = {
      submissionKey: randomUUID(),
      intakeSlug: "eastleigh-intake",
      programmeSlug: "test-programme",
      fullName: "Test Applicant",
      phone: "0700000001",
      email: "first@example.test",
      privacyNoticeVersion: NOTICE,
      privacyAcknowledged: true,
    };
    expect((await pub("POST", "/applications", form)).status).toBe(409);
    expect((await pub("GET", "/application-form")).body!.data).toEqual({
      available: false,
      privacyNotice: null,
    });
    expect(
      (await admin("PUT", "/settings/applications.privacyNoticeVersion", { value: NOTICE })).status,
    ).toBe(200);
    const url = "https://academy.example.test/privacy";
    expect(
      (await admin("PUT", "/settings/applications.privacyNoticeUrl", { value: url })).status,
    ).toBe(200);
    expect((await pub("GET", "/application-form")).body!.data).toEqual({
      available: true,
      privacyNotice: { version: NOTICE, url },
    });
    expect((await admin("PUT", "/settings/no.such.setting", { value: 1 })).status).toBe(400);
  });

  it("takes an application without an account, idempotently, and gives token access", async () => {
    const form = {
      submissionKey: randomUUID(),
      intakeSlug: "eastleigh-intake",
      fullName: "Test Applicant",
      phone: "0712 345 678",
      email: "Applicant@Example.test",
      privacyNoticeVersion: NOTICE,
      privacyAcknowledged: true,
    };
    const response = await pub("POST", "/applications", form);
    expect(response.headers["cache-control"]).toBe("no-store");
    const first = created(response);
    expect(first).toMatchObject({
      status: "submitted",
      programme: "Test Programme", // the only programme: selected automatically
      registrationFee: { amountMinor: 999_900, currency: "KES", state: "unpaid" },
    });
    const again = created(await pub("POST", "/applications", form));
    expect(again.reference).toBe(first.reference);
    ids.reference = first.reference;
    ids.accessToken = first.accessToken;

    const mine = await own(first.accessToken);
    expect(mine.status).toBe(200);
    expect(mine.headers["cache-control"]).toBe("no-store");
    expect(mine.body!.data).toMatchObject({ reference: first.reference, status: "submitted" });
    expect(JSON.stringify(mine.body)).not.toMatch(/accessToken|example\.test|712345678/);
    expect((await pub("GET", "/applications/current")).status).toBe(401);
    expect((await own("not-a-token")).status).toBe(401);

    // The same email again (another form) is refused without details.
    const duplicate = await pub("POST", "/applications", { ...form, submissionKey: randomUUID() });
    expect(duplicate.status).toBe(409);
    expect(JSON.stringify(duplicate.body)).not.toContain(first.reference);
    // Removed: reference-and-phone lookups and applicant payment reports.
    expect((await pub("POST", "/applications/status", {})).status).toBe(404);
    expect((await pub("POST", "/payments", {})).status).toBe(404);
  });

  it("shows unavailable intakes only when asked, uncached, and refuses their applications", async () => {
    const list = (query = "") => pub("GET", `/intakes${query}`);
    const one = (query = "") => pub("GET", `/intakes/eastleigh-intake${query}`);
    const plain = await list();
    expect(plain.headers["cache-control"]).toBe("no-store");
    expect(plain.body!.data).toHaveLength(1);
    expect(plain.body!.data[0]).not.toHaveProperty("availability");
    const all = await list("?include=all");
    expect(all.headers["cache-control"]).toBe("no-store");
    expect(all.body!.data).toEqual([{ ...plain.body!.data[0], availability: "open" }]);
    expect((await list("?include=drafts")).status).toBe(400);
    expect((await list("?utm_source=x")).status).toBe(200);

    // A form loaded while the intake was open is sent after its last day.
    const form = {
      submissionKey: randomUUID(),
      intakeSlug: "eastleigh-intake",
      programmeSlug: "test-programme",
      fullName: "Late Applicant",
      phone: "0712 345 679",
      email: "late@example.test",
      privacyNoticeVersion: NOTICE,
      privacyAcknowledged: true,
    };
    const now = new Date();
    for (const [at, availability] of [
      ["2026-12-13T20:59:59Z", "upcoming"],
      ["2027-01-31T21:00:00Z", "closed"],
    ]) {
      vi.setSystemTime(new Date(at));
      expect((await list()).body!.data).toEqual([]);
      expect((await one()).status).toBe(404);
      expect((await one("?include=all")).body!.data.availability).toBe(availability);
      const refused = await pub("POST", "/applications", form, "203.0.113.77");
      expect(refused.status).toBe(409);
      expect(refused.body!.error.details).toEqual({ reason: "not_open" });
    }
    vi.setSystemTime(now);
  });

  it("lets an administrator review, accept and enrol once paid", async () => {
    const applications = await admin("GET", "/academy/applications?status=submitted");
    expect(
      applications.body!.data.length ?? applications.body!.data.applications?.length,
    ).toBeTruthy();
    const list = Array.isArray(applications.body!.data)
      ? applications.body!.data
      : applications.body!.data.applications;
    ids.application = list[0].id;

    // Not enrollable before acceptance and payment.
    expect(
      (await admin("POST", "/academy/enrollments", { applicationId: ids.application })).status,
    ).toBe(409);

    // The applicant pays through hosted checkout; a signed webhook confirms it.
    const bearer = { authorization: `Bearer ${ids.accessToken}` };
    expect((await own(ids.accessToken)).body!.data.payment).toMatchObject({
      state: "unpaid",
      canPay: true,
    });
    const checkout = await pub(
      "POST",
      "/applications/current/payment",
      undefined,
      undefined,
      bearer,
    );
    expect(checkout.status, JSON.stringify(checkout.body)).toBe(200);
    expect(checkout.body!.data.status).toBe("redirect");
    expect(checkout.body!.data.checkoutUrl).toMatch(/^https:\/\/checkout\.paystack\.com\//);
    const [initialize] = fake.requests;
    expect(initialize).toMatchObject({
      method: "POST",
      path: "/transaction/initialize",
      body: { amount: 999_900, currency: "KES", email: "applicant@example.test" },
    });
    // Starting again reuses the open checkout rather than creating another.
    const again = await pub("POST", "/applications/current/payment", undefined, undefined, bearer);
    expect(again.body!.data.checkoutUrl).toBe(checkout.body!.data.checkoutUrl);
    expect(fake.transactions.size).toBe(1);
    const reference = [...fake.transactions.keys()][0];
    ids.paymentReference = reference;

    // Returning before paying proves nothing.
    const early = await pub(
      "POST",
      "/applications/current/payment/check",
      undefined,
      undefined,
      bearer,
    );
    expect(early.body!.data.payment.state).toBe("processing");

    fake.settle(reference, { channel: "mobile_money" });
    const hook = fake.webhook(reference);
    const tampered = await t.app.inject({
      method: "POST",
      url: "/v1/webhooks/paystack",
      headers: hook.headers,
      payload: hook.body.replace("999900", "1"),
    });
    expect(tampered.statusCode).toBe(401);
    const delivered = await t.app.inject({
      method: "POST",
      url: "/v1/webhooks/paystack",
      headers: hook.headers,
      payload: hook.body,
    });
    expect(delivered.statusCode).toBe(200);
    // Paystack may deliver twice.
    const redelivered = await t.app.inject({
      method: "POST",
      url: "/v1/webhooks/paystack",
      headers: hook.headers,
      payload: hook.body,
    });
    expect(redelivered.statusCode).toBe(200);
    await vi.waitFor(async () => {
      expect((await own(ids.accessToken, "203.0.113.11")).body!.data.registrationFee.state).toBe(
        "paid",
      );
    });
    const view = (await own(ids.accessToken, "203.0.113.11")).body!.data;
    expect(view.payment).toMatchObject({ state: "paid", canPay: false });
    const settled = await pub(
      "POST",
      "/applications/current/payment",
      undefined,
      undefined,
      bearer,
    );
    expect(settled.body!.data).toEqual({ status: "paid" });
    const balance = await admin("GET", `/academy/applications/${ids.application}/balance`);
    expect(balance.body!.data.obligations[0]).toMatchObject({
      status: "settled",
      paidMinor: 999_900,
    });

    expect(
      (
        await admin("POST", `/academy/applications/${ids.application}/decisions`, {
          decision: "start_review",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await admin("POST", `/academy/applications/${ids.application}/decisions`, {
          decision: "bogus",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await admin("POST", `/academy/applications/${ids.application}/decisions`, {
          decision: "accept",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await admin("POST", `/academy/applications/${ids.application}/decisions`, {
          decision: "accept",
        })
      ).status,
    ).toBe(409);

    const enrolment = created(
      await admin("POST", "/academy/enrollments", {
        applicationId: ids.application,
        trainingClassId: ids.class,
      }),
    );
    expect(enrolment.id).toBeDefined();
    const detail = await admin("GET", `/academy/applications/${ids.application}`);
    expect(detail.status).toBe(200);
  });

  it("shows staff the online payment, re-checks it with Paystack, and has no manual payment entry", async () => {
    const attempts = await admin(
      "GET",
      `/academy/applications/${ids.application}/payment-attempts`,
    );
    expect(attempts.status).toBe(200);
    expect(attempts.body!.data).toHaveLength(1);
    expect(attempts.body!.data[0]).toMatchObject({
      reference: ids.paymentReference,
      status: "succeeded",
      channel: "mobile_money",
      mode: "test",
    });
    const recheck = await admin(
      "POST",
      `/academy/payment-attempts/${attempts.body!.data[0].id}/check`,
    );
    expect(recheck.body!.data).toMatchObject({ status: "succeeded" });
    expect((await admin("GET", "/academy/payment-issues")).body!.data).toEqual([]);
    const recent = await admin("GET", "/academy/payment-attempts");
    expect(recent.status).toBe(200);
    expect(recent.body!.data[0]).toMatchObject({
      applicationReference: ids.reference,
      status: "succeeded",
    });
    expect((await admin("GET", "/academy/payment-attempts?status=bogus")).status).toBe(400);
    // Stored webhook events keep no customer or card details.
    const stored = JSON.stringify(await t.db.query.paymentProviderEvents.findMany());
    expect(stored).not.toMatch(/should-not-be-stored|AUTH_secret|4081/);
    // Removed: manual recording, claim verification and the pending-claims list.
    expect((await admin("POST", "/academy/payments", {})).status).toBe(404);
    expect((await admin("GET", "/academy/payments/pending")).status).toBe(404);
    expect((await admin("POST", `/academy/payments/${randomUUID()}/verification`, {})).status).toBe(
      404,
    );
  });

  it("rate-limits public lookups per client with Retry-After, using configured limits", async () => {
    expect(
      (
        await admin("PUT", "/settings/rateLimits.applicationLookups", {
          value: { limit: 2, windowMinutes: 60 },
        })
      ).status,
    ).toBe(200);
    const lookup = (ip: string) => own(ids.accessToken, ip);
    expect((await lookup("198.51.100.7")).status).toBe(200);
    expect((await lookup("198.51.100.7")).status).toBe(200);
    const limited = await lookup("198.51.100.7");
    expect(limited).toMatchObject({ status: 429, body: { error: { code: "rate_limited" } } });
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect((await lookup("198.51.100.8")).status).toBe(200); // other clients unaffected
  });

  it("audits administrative and public actions without applicant personal data", async () => {
    const audit = await admin("GET", "/audit?limit=200");
    expect(audit.status).toBe(200);
    const actions = audit.body!.data.events.map((e: { action: string }) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "intake.status_changed",
        "application.submitted",
        "payment.received",
        "enrollment.created",
        "setting.updated",
      ]),
    );
    const text = JSON.stringify(audit.body);
    expect(text).not.toContain("712345678");
    expect(text).not.toContain("Applicant");
    const page = await admin("GET", "/audit?limit=2");
    expect(page.body!.data.events).toHaveLength(2);
    const next = await admin("GET", `/audit?limit=2&cursor=${page.body!.data.nextCursor}`);
    expect(next.body!.data.events[0].id).toBeLessThan(page.body!.data.events[1].id);
  });
});

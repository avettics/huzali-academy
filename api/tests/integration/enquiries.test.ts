import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import { auditEvents, enquiries } from "@/database/schema";
import type { Database } from "@/database/types";
import { getEnquiry, listEnquiries, setEnquiryStatus } from "@/modules/enquiries/admin";
import { submitEnquiry } from "@/modules/enquiries/public";
import { getOverview } from "@/modules/overview/overview";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { expectCode } from "../support/expect";

let clients = 0;

describe("website enquiries", () => {
  let db: Database;
  let admin: AdminContext;
  const ctx = () => ({ db, clientId: `203.0.113.${++clients}` });
  const partnership = (overrides: Record<string, unknown> = {}) => ({
    submissionKey: randomUUID(),
    kind: "partnership",
    fullName: "Achieng Otieno",
    email: " Achieng@Example.test ",
    phone: "0712 345 678",
    organisation: "Example Foundation",
    organisationType: "NGOs & CBOs",
    message: "We would like to sponsor a cohort of trainees.",
    privacyNoticeVersion: "v1",
    privacyAcknowledged: true,
    ...overrides,
  });

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
  });

  it("accepts partnership and contact messages once a privacy notice is set", async () => {
    await expectCode(submitEnquiry(ctx(), partnership()), "conflict");
    await updateSetting(admin, "applications.privacyNoticeVersion", "v1");
    await updateSetting(
      admin,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy-notice",
    );

    const values = partnership();
    expect(await submitEnquiry(ctx(), values)).toEqual({ received: true });
    // The same form sent twice records one message.
    expect(await submitEnquiry(ctx(), values)).toEqual({ received: true });
    await submitEnquiry(
      ctx(),
      partnership({
        kind: "contact",
        organisation: null,
        organisationType: null,
        phone: null,
        fullName: "Mary Wambui",
      }),
    );

    const rows = await db.select().from(enquiries);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.kind === "partnership")).toMatchObject({
      email: "achieng@example.test",
      phone: "+254712345678",
      status: "new",
    });

    // Validation: organisation for partnerships, notice version, acknowledgement, message.
    await expectCode(submitEnquiry(ctx(), partnership({ organisation: "" })), "validation_failed");
    await expectCode(
      submitEnquiry(ctx(), partnership({ privacyNoticeVersion: "old" })),
      "validation_failed",
    );
    await expectCode(
      submitEnquiry(ctx(), partnership({ privacyAcknowledged: false })),
      "validation_failed",
    );
    await expectCode(submitEnquiry(ctx(), partnership({ message: "Hi" })), "validation_failed");
    await expectCode(submitEnquiry(ctx(), partnership({ phone: "12" })), "validation_failed");

    // Rate limited per client (default 5 an hour).
    const same = { db, clientId: "198.51.100.200" };
    for (let i = 0; i < 5; i++) await submitEnquiry(same, partnership());
    await expectCode(submitEnquiry(same, partnership()), "rate_limited");
  });

  it("lets staff read and follow up, audited, with the permission only", async () => {
    await updateSetting(admin, "applications.privacyNoticeVersion", "v1");
    await updateSetting(
      admin,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy-notice",
    );
    await submitEnquiry(ctx(), partnership());
    await submitEnquiry(
      ctx(),
      partnership({ kind: "contact", organisation: null, fullName: "Mary Wambui" }),
    );

    const list = await listEnquiries(admin);
    expect(list).toHaveLength(2);
    expect(list[0]).not.toHaveProperty("email");
    expect((await listEnquiries(admin, { kind: "partnership" })).map((e) => e.fullName)).toEqual([
      "Achieng Otieno",
    ]);
    expect((await listEnquiries(admin, { search: "foundation" })).map((e) => e.fullName)).toEqual([
      "Achieng Otieno",
    ]);
    expect((await getOverview(admin)).enquiries).toMatchObject({
      newPartnership: 1,
      newContact: 1,
    });

    const id = (await listEnquiries(admin, { kind: "partnership" }))[0].id;
    const detail = await getEnquiry(admin, id);
    expect(detail.enquiry).toMatchObject({
      message: "We would like to sponsor a cohort of trainees.",
      status: "new",
    });
    expect(detail.enquiry).not.toHaveProperty("submissionKey");
    expect(detail.allowedStatuses).toEqual(["in_progress", "closed"]);

    await setEnquiryStatus(admin, {
      enquiryId: id,
      status: "in_progress",
      note: "Called them back",
    });
    await expectCode(
      setEnquiryStatus(admin, { enquiryId: id, status: "new" }),
      "invalid_transition",
    );
    await setEnquiryStatus(admin, { enquiryId: id, status: "closed" });
    const after = await getEnquiry(admin, id);
    expect(after.enquiry.status).toBe("closed");
    expect(after.enquiry.handledBy).toBeTruthy();
    expect(after.history.map((h) => h.data.to)).toEqual(["closed", "in_progress"]);
    expect((await getOverview(admin)).enquiries).toMatchObject({
      newPartnership: 0,
      newContact: 1,
    });

    const views = (await db.select().from(auditEvents)).filter(
      (e) => e.action === "enquiry.viewed",
    );
    expect(views).toHaveLength(2);

    const outsider = await signInAdmin(db, ["academy.applications.read"]);
    await expectCode(listEnquiries({ db, actor: outsider.actor }), "forbidden");
    await expectCode(getEnquiry({ db, actor: outsider.actor }, id), "forbidden");
  });
});

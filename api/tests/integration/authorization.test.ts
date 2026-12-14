import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { createLocation } from "@/modules/academy/locations";
import { publishIntake } from "@/modules/academy/intakes";
import { setFee } from "@/modules/academy/fees";
import { resolveActor } from "@/auth/actor";
import { adminPermissions, adminUsers, auditEvents, locations } from "@/database/schema";
import type { Database } from "@/database/types";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { FakeIdentity } from "../support/identity";

const location = {
  name: "Test",
  slug: "test",
  city: "Nairobi",
  timeZone: "Africa/Nairobi",
};

describe("authorization", () => {
  let db: Database;
  beforeAll(async () => {
    ({ db } = await createTestDatabase());
  });

  it("rejects callers who are not signed in", async () => {
    await expectCode(createLocation({ db, actor: null }, location), "unauthenticated");
    expect(await db.select().from(locations)).toHaveLength(0);
  });

  it("rejects administrators without the permission, and writes nothing", async () => {
    const { actor } = await signInAdmin(db, ["academy.programmes.manage"]);
    await expectCode(createLocation({ db, actor }, location), "forbidden");
    expect(await db.select().from(locations)).toHaveLength(0);
    expect(await db.select().from(auditEvents)).toHaveLength(0);
  });

  it("separates configuring an intake from publishing it", async () => {
    const all = await signInAdmin(db, ALL_PERMISSIONS);
    const { intake } = await configureEastleigh({ db, actor: all.actor });
    const editor = await signInAdmin(
      db,
      ALL_PERMISSIONS.filter((p) => p !== "academy.intakes.publish"),
    );
    await expectCode(publishIntake({ db, actor: editor.actor }, intake.id), "forbidden");
    const feeless = await signInAdmin(db, ["academy.intakes.manage"]);
    await expectCode(
      setFee({ db, actor: feeless.actor }, { intakeId: intake.id, kind: "tuition", amount: "1" }),
      "forbidden",
    );
  });

  it("a Clerk user is an administrator only through an active, linked record", async () => {
    const identity = new FakeIdentity();
    const { clerkUserId, adminUserId } = await signInAdmin(db, ["academy.locations.manage"]);
    expect(await resolveActor(db, identity, clerkUserId)).not.toBeNull();
    expect(await resolveActor(db, identity, null)).toBeNull();
    expect(await resolveActor(db, identity, undefined)).toBeNull();

    // Signed in with Clerk, but never invited: no access, no record created.
    identity.addUser({
      id: "user_stranger",
      verifiedEmails: ["s@example.test"],
    });
    expect(await resolveActor(db, identity, "user_stranger")).toBeNull();
    expect(
      await db.select().from(adminUsers).where(eq(adminUsers.clerkUserId, "user_stranger")),
    ).toHaveLength(0);

    // Suspension takes effect on the next request, whatever Clerk says.
    await db.update(adminUsers).set({ status: "suspended" }).where(eq(adminUsers.id, adminUserId));
    expect(await resolveActor(db, identity, clerkUserId)).toBeNull();
  });

  it("refuses an in-flight request once access is revoked or suspended", async () => {
    const { actor, adminUserId } = await signInAdmin(db, ["academy.locations.manage"]);
    await db.delete(adminPermissions).where(eq(adminPermissions.adminUserId, adminUserId));
    await expectCode(createLocation({ db, actor }, { ...location, slug: "late-1" }), "forbidden");

    const other = await signInAdmin(db, ["academy.locations.manage"]);
    await db
      .update(adminUsers)
      .set({ status: "suspended" })
      .where(eq(adminUsers.id, other.adminUserId));
    await expectCode(
      createLocation({ db, actor: other.actor }, { ...location, slug: "late-2" }),
      "forbidden",
    );
  });

  it("each Clerk user id links to at most one administrator", async () => {
    const { clerkUserId } = await signInAdmin(db, []);
    await expect(
      db.insert(adminUsers).values({
        clerkUserId,
        email: "other@example.test",
        displayName: "Other",
      }),
    ).rejects.toThrow();
  });

  it("ignores unknown permission names in the database", async () => {
    const { clerkUserId, adminUserId } = await signInAdmin(db, ["academy.locations.manage"]);
    await db.insert(adminPermissions).values({ adminUserId, permission: "everything.manage" });
    const actor = await resolveActor(db, new FakeIdentity(), clerkUserId);
    expect([...actor!.permissions]).toEqual(["academy.locations.manage"]);
  });
});

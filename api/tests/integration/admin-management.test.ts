import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import {
  grantToAdministratorManagers,
  reactivateAdmin,
  setAdminPermissions,
  suspendAdmin,
} from "@/modules/administrators/admins";
import {
  acceptAdminInvitation,
  inviteAdmin,
  inviteFirstAdmin,
  listAdminInvitations,
  revokeAdminInvitation,
} from "@/modules/administrators/invitations";
import { resolveActor } from "@/auth/actor";
import { PERMISSIONS } from "@/auth/permissions";
import { adminInvitations, adminPermissions, adminUsers, auditEvents } from "@/database/schema";
import type { Database } from "@/database/types";
import { getSetting, listSettings, updateSetting } from "@/modules/settings/settings";

import { createTestDatabase, signInAdmin } from "../support/db";
import { expectCode } from "../support/expect";
import { FakeIdentity } from "../support/identity";

const DAY = 86_400_000;

describe("administrator onboarding and management", () => {
  let db: Database;
  let identity: FakeIdentity;

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    identity = new FakeIdentity();
  });

  it("bootstraps the first administrator once, with every permission", async () => {
    const invitation = await inviteFirstAdmin(
      db,
      { email: "Owner@Example.test", displayName: "Owner" },
      { identity },
    );
    expect(identity.invitations).toHaveLength(1);
    expect(identity.invitations[0]).toMatchObject({
      email: "owner@example.test",
      adminInvitationId: invitation.id,
      expiresInDays: 7,
    });
    await expectCode(
      inviteFirstAdmin(db, { email: "x@example.test", displayName: "X" }, { identity }),
      "conflict",
    );

    identity.addUser({
      id: "user_owner",
      verifiedEmails: ["owner@example.test"],
      adminInvitationId: invitation.id,
    });
    const actor = await resolveActor(db, identity, "user_owner");
    expect(actor?.email).toBe("owner@example.test");
    expect([...actor!.permissions].sort()).toEqual([...PERMISSIONS].sort());

    // Later requests use the link, not Clerk lookups or the invitation.
    const lookups = identity.lookups;
    expect(await resolveActor(db, identity, "user_owner")).not.toBeNull();
    expect(identity.lookups).toBe(lookups);

    const [audit] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "admin_invitation.created"));
    expect(audit.actorKind).toBe("system");
  });

  it("invites with chosen permissions, and accepts only a verified, matching email", async () => {
    const { actor } = await signInAdmin(db, ["platform.users.manage"]);
    const ctx = { db, actor };
    const invitation = await inviteAdmin(
      ctx,
      {
        email: "finance@example.test",
        displayName: "Finance",
        permissions: [
          "academy.payments.manage",
          "academy.applications.read",
          "academy.payments.manage",
        ],
      },
      { identity },
    );

    // Unverified email, or a different invitation in Clerk metadata: refused.
    identity.addUser({ id: "user_a", verifiedEmails: [] });
    expect(await resolveActor(db, identity, "user_a")).toBeNull();
    identity.addUser({
      id: "user_b",
      verifiedEmails: ["finance@example.test"],
      adminInvitationId: "00000000-0000-4000-8000-000000000000",
    });
    expect(await resolveActor(db, identity, "user_b")).toBeNull();

    identity.addUser({
      id: "user_c",
      verifiedEmails: ["FINANCE@example.test"],
    });
    const finance = await resolveActor(db, identity, "user_c");
    expect([...finance!.permissions].sort()).toEqual([
      "academy.applications.read",
      "academy.payments.manage",
    ]);

    // Accepted once only: another account with the same email gets nothing.
    identity.addUser({
      id: "user_d",
      verifiedEmails: ["finance@example.test"],
    });
    expect(await resolveActor(db, identity, "user_d")).toBeNull();
    const [row] = await db
      .select()
      .from(adminInvitations)
      .where(eq(adminInvitations.id, invitation.id));
    expect(row.status).toBe("accepted");
  });

  it("refuses expired and revoked invitations", async () => {
    const { actor } = await signInAdmin(db, ["platform.users.manage"]);
    const ctx = { db, actor };
    const old = new Date(Date.now() - 8 * DAY);
    await inviteAdmin(
      ctx,
      {
        email: "late@example.test",
        displayName: "Late",
        permissions: ["academy.applications.read"],
      },
      { identity, now: old },
    );
    identity.addUser({
      id: "user_late",
      verifiedEmails: ["late@example.test"],
    });
    expect(await resolveActor(db, identity, "user_late")).toBeNull();
    expect((await listAdminInvitations(ctx))[0].status).toBe("expired");

    // An expired invitation does not block a new one for the same email.
    const fresh = await inviteAdmin(
      ctx,
      {
        email: "late@example.test",
        displayName: "Late",
        permissions: ["academy.applications.read"],
      },
      { identity },
    );
    await expectCode(
      inviteAdmin(
        ctx,
        {
          email: "late@example.test",
          displayName: "Late",
          permissions: ["academy.applications.read"],
        },
        { identity },
      ),
      "conflict",
    );
    await revokeAdminInvitation(ctx, fresh.id, { identity });
    expect(identity.invitations.at(-1)?.revoked).toBe(true);
    expect(await resolveActor(db, identity, "user_late")).toBeNull();
    await expectCode(revokeAdminInvitation(ctx, fresh.id, { identity }), "invalid_transition");
  });

  it("withdraws an invitation whose email could not be sent", async () => {
    const { actor } = await signInAdmin(db, ["platform.users.manage"]);
    identity.failNextInvitation = true;
    await expectCode(
      inviteAdmin(
        { db, actor },
        {
          email: "x@example.test",
          displayName: "X",
          permissions: ["academy.applications.read"],
        },
        { identity },
      ),
      "unavailable",
    );
    const [row] = await db.select().from(adminInvitations);
    expect(row.status).toBe("revoked");
    expect(
      await acceptAdminInvitation(db, {
        id: "user_x",
        verifiedEmails: ["x@example.test"],
        adminInvitationId: null,
      }),
    ).toBeNull();
  });

  it("only platform.users.manage holders invite, and existing administrators cannot be re-invited", async () => {
    const { actor } = await signInAdmin(db, ["platform.settings.manage"]);
    await expectCode(
      inviteAdmin(
        { db, actor },
        {
          email: "y@example.test",
          displayName: "Y",
          permissions: ["academy.applications.read"],
        },
        { identity },
      ),
      "forbidden",
    );
    const manager = await signInAdmin(db, ["platform.users.manage"]);
    await expectCode(
      inviteAdmin(
        { db, actor: manager.actor },
        {
          email: manager.actor!.email.toUpperCase(),
          displayName: "Me",
          permissions: ["academy.applications.read"],
        },
        { identity },
      ),
      "conflict",
    );
    await expectCode(
      inviteAdmin(
        { db, actor: manager.actor },
        {
          email: "z@example.test",
          displayName: "Z",
          permissions: ["not.real"],
        },
        { identity },
      ),
      "validation_failed",
    );
    expect(identity.invitations).toHaveLength(0);
  });

  it("changes permissions and suspends without ever locking everyone out", async () => {
    const owner = await signInAdmin(db, ["platform.users.manage"]);
    const ctx = { db, actor: owner.actor };
    const other = await signInAdmin(db, ["academy.applications.read"]);

    await expectCode(
      setAdminPermissions(ctx, {
        adminUserId: owner.adminUserId,
        permissions: [],
      }),
      "conflict",
    );
    await expectCode(suspendAdmin(ctx, { adminUserId: owner.adminUserId }), "conflict");

    await setAdminPermissions(ctx, {
      adminUserId: other.adminUserId,
      permissions: ["platform.users.manage", "academy.applications.read"],
    });
    // Now someone else can manage administrators, so the owner may step down.
    await setAdminPermissions(ctx, {
      adminUserId: owner.adminUserId,
      permissions: ["academy.applications.read"],
    });

    const second = {
      db,
      actor: await resolveActor(db, identity, other.clerkUserId),
    };
    await suspendAdmin(second, {
      adminUserId: owner.adminUserId,
      reason: "Left the Academy",
    });
    expect(await resolveActor(db, identity, owner.clerkUserId)).toBeNull();
    await expectCode(
      suspendAdmin(second, { adminUserId: owner.adminUserId }),
      "invalid_transition",
    );
    await reactivateAdmin(second, { adminUserId: owner.adminUserId });
    expect(await resolveActor(db, identity, owner.clerkUserId)).not.toBeNull();

    const actions = (await db.select().from(auditEvents)).map((e) => e.action);
    expect(actions).toEqual([
      "admin.permissions_changed",
      "admin.permissions_changed",
      "admin.suspended",
      "admin.reactivated",
    ]);
    const [{ status }] = await db
      .select({ status: adminUsers.status })
      .from(adminUsers)
      .where(eq(adminUsers.id, owner.adminUserId));
    expect(status).toBe("active");
  });
});

describe("operational settings", () => {
  it("default, validate, store, audit and require platform.settings.manage", async () => {
    const { db } = await createTestDatabase();
    expect(await getSetting(db, "admins.invitationExpiryDays")).toBe(7);
    expect(await getSetting(db, "applications.privacyNoticeVersion")).toBeNull();

    const reader = await signInAdmin(db, ["academy.applications.read"]);
    await expectCode(
      updateSetting({ db, actor: reader.actor }, "admins.invitationExpiryDays", 3),
      "forbidden",
    );
    const { actor } = await signInAdmin(db, ["platform.settings.manage"]);
    const ctx = { db, actor };
    await expectCode(updateSetting(ctx, "admins.invitationExpiryDays", 90), "validation_failed");
    await expectCode(updateSetting(ctx, "no.such.setting", 1), "validation_failed");
    await updateSetting(ctx, "admins.invitationExpiryDays", 3);
    await updateSetting(ctx, "rateLimits.applicationSubmissions", {
      limit: 2,
      windowMinutes: 10,
    });
    expect(await getSetting(db, "admins.invitationExpiryDays")).toBe(3);
    const listed = await listSettings(ctx);
    expect(listed.find((s) => s.key === "rateLimits.applicationSubmissions")?.value).toEqual({
      limit: 2,
      windowMinutes: 10,
    });
    const [audit] = await db.select().from(auditEvents);
    expect(audit.data).toEqual({
      key: "admins.invitationExpiryDays",
      from: 7,
      to: 3,
    });
  });
});

describe("granting a new permission to administrator managers", () => {
  let db: Database;

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
  });

  it("grants a new permission to active administrators who manage administrators, once, audited", async () => {
    const owner = await signInAdmin(db, ["platform.users.manage"]);
    const reviewer = await signInAdmin(db, ["academy.applications.read"]);
    const suspended = await signInAdmin(db, ["platform.users.manage"], { status: "suspended" });

    expect(await grantToAdministratorManagers(db, "platform.enquiries.manage")).toEqual([
      owner.adminUserId,
    ]);
    expect(await grantToAdministratorManagers(db, "platform.enquiries.manage")).toEqual([]);
    await expectCode(grantToAdministratorManagers(db, "platform.nonsense"), "validation_failed");

    const holders = await db
      .select({ id: adminPermissions.adminUserId })
      .from(adminPermissions)
      .where(eq(adminPermissions.permission, "platform.enquiries.manage"));
    expect(holders.map((h) => h.id)).toEqual([owner.adminUserId]);
    expect(holders.map((h) => h.id)).not.toContain(reviewer.adminUserId);
    expect(holders.map((h) => h.id)).not.toContain(suspended.adminUserId);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "admin.permissions_changed"));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorKind: "system",
      entityId: owner.adminUserId,
      data: { granted: ["platform.enquiries.manage"], revoked: [] },
    });
  });
});

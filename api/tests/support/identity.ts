import type { IdentityInvitationRequest, IdentityProvider, IdentityUser } from "@/auth/identity";

/*
 * Stands in for Clerk: holds users in memory and records invitations, so
 * tests exercise the real linking rules without network calls.
 */
export class FakeIdentity implements IdentityProvider {
  users = new Map<string, IdentityUser>();
  invitations: (IdentityInvitationRequest & {
    id: string;
    revoked: boolean;
  })[] = [];
  failNextInvitation = false;
  lookups = 0;

  addUser(user: { id: string; verifiedEmails: string[]; adminInvitationId?: string | null }) {
    this.users.set(user.id, {
      id: user.id,
      verifiedEmails: user.verifiedEmails.map((e) => e.toLowerCase()),
      adminInvitationId: user.adminInvitationId ?? null,
    });
  }

  async getUser(userId: string) {
    this.lookups += 1;
    return this.users.get(userId) ?? null;
  }

  async createInvitation(request: IdentityInvitationRequest) {
    if (this.failNextInvitation) {
      this.failNextInvitation = false;
      throw new Error("Clerk unavailable");
    }
    const id = `inv_${this.invitations.length + 1}`;
    this.invitations.push({ ...request, id, revoked: false });
    return id;
  }

  async revokeInvitation(providerInvitationId: string) {
    const invitation = this.invitations.find((i) => i.id === providerInvitationId);
    if (invitation) invitation.revoked = true;
  }
}

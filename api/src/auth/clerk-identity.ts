import { createClerkClient, type ClerkClient } from "@clerk/backend";

import { ADMIN_INVITATION_METADATA_KEY, type IdentityProvider } from "@/auth/identity";

/* Where an invitation link lands: the admin portal's invitation-only sign-up page. */
export const ADMIN_SIGN_UP_PATH = "/sign-up";

/*
 * The Clerk-backed identity provider. Server-side only: the client holds
 * CLERK_SECRET_KEY. Invitation links send the invitee to the admin portal
 * (ADMIN_URL), never to a public site.
 */
export function createClerkIdentity(
  getClient: () => Promise<ClerkClient>,
  adminUrl: string,
): IdentityProvider {
  return {
    async getUser(userId) {
      const client = await getClient();
      try {
        const user = await client.users.getUser(userId);
        const invitationId = user.publicMetadata?.[ADMIN_INVITATION_METADATA_KEY];
        return {
          id: user.id,
          verifiedEmails: user.emailAddresses
            .filter((address) => address.verification?.status === "verified")
            .map((address) => address.emailAddress.toLowerCase()),
          adminInvitationId: typeof invitationId === "string" ? invitationId : null,
        };
      } catch (error) {
        if ((error as { status?: number }).status === 404) return null;
        throw error;
      }
    },

    async createInvitation({ email, adminInvitationId, expiresInDays }) {
      const client = await getClient();
      const invitation = await client.invitations.createInvitation({
        emailAddress: email,
        publicMetadata: { [ADMIN_INVITATION_METADATA_KEY]: adminInvitationId },
        redirectUrl: `${adminUrl}${ADMIN_SIGN_UP_PATH}`,
        expiresInDays,
        notify: true,
        ignoreExisting: true,
      });
      return invitation.id;
    },

    async revokeInvitation(providerInvitationId) {
      const client = await getClient();
      await client.invitations.revokeInvitation(providerInvitationId);
    },
  };
}

/* Convenience: a provider over a fresh Clerk client for a secret key. */
export function clerkIdentityFor(secretKey: string, adminUrl: string) {
  const client = createClerkClient({ secretKey });
  return createClerkIdentity(async () => client, adminUrl);
}

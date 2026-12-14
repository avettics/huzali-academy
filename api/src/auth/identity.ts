/*
 * What the backend needs from the identity provider (Clerk). Services depend
 * on this interface rather than on Clerk directly, so tests can supply a fake
 * and no service ever handles a password or session token.
 */
export type IdentityUser = Readonly<{
  id: string;
  /* Lower-cased email addresses the user has proved they own. */
  verifiedEmails: readonly string[];
  /*
   * The admin invitation this user signed up through. Read from Clerk public
   * metadata, which only our backend can write.
   */
  adminInvitationId: string | null;
}>;

export type IdentityInvitationRequest = {
  email: string;
  adminInvitationId: string;
  expiresInDays: number;
};

export interface IdentityProvider {
  getUser(userId: string): Promise<IdentityUser | null>;
  /* Sends the sign-up invitation email; returns the provider's invitation id. */
  createInvitation(request: IdentityInvitationRequest): Promise<string>;
  revokeInvitation(providerInvitationId: string): Promise<void>;
}

/* Public-metadata key carrying our invitation id on Clerk invitations and users. */
export const ADMIN_INVITATION_METADATA_KEY = "huzaliAdminInvitationId";

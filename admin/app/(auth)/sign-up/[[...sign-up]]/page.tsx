import { SignUp } from "@clerk/nextjs";

/*
 * Invitation acceptance only. Administrators are invited from the API
 * (POST /v1/admin/administrators/invitations); the Clerk instance is
 * invite-only, so this page cannot create an account without a ticket.
 */
export const metadata = { title: "Accept invitation" };

export default function SignUpPage() {
  return <SignUp />;
}

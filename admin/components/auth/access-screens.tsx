import { RetryAction, SignOutAction } from "@/components/layout/access-actions";
import { AccessScreen } from "@/components/layout/access-screen";
import { AccessDeniedState, ServiceUnavailableState } from "@/components/shared/states";

/* 401 from /v1/admin/me: Clerk session present but not accepted by the API. */
export function SessionNotVerifiedScreen() {
  return (
    <AccessScreen>
      <AccessDeniedState
        className="border-0"
        headingLevel={1}
        title="Your session couldn’t be verified"
        description="Sign out and sign in again. If this keeps happening, contact a Huzali administrator."
        action={<SignOutAction />}
      />
    </AccessScreen>
  );
}

/* 403 from /v1/admin/me: not an administrator, suspended or removed. Deliberately gives no reason. */
export function NotAnAdministratorScreen() {
  return (
    <AccessScreen>
      <AccessDeniedState
        className="border-0"
        headingLevel={1}
        description="This account isn’t an active Huzali administrator. If you think it should be, ask a Huzali administrator to review your access."
        action={<SignOutAction />}
      />
    </AccessScreen>
  );
}

/* 5xx, timeout or network failure reaching the API. */
export function ServiceUnavailableScreen({ requestId }: { requestId?: string }) {
  return (
    <AccessScreen>
      <ServiceUnavailableState
        className="border-0"
        headingLevel={1}
        requestId={requestId}
        action={
          <div className="flex gap-2">
            <RetryAction />
            <SignOutAction />
          </div>
        }
      />
    </AccessScreen>
  );
}

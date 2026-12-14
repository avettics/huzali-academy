"use client";

import { useClerk } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export function SignOutAction({ label = "Sign out" }: { label?: string }) {
  const clerk = useClerk();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await clerk.signOut({ redirectUrl: "/sign-in" });
      }}
    >
      {pending && <Spinner />}
      {label}
    </Button>
  );
}

export function RetryAction() {
  const router = useRouter();
  return <Button onClick={() => router.refresh()}>Try again</Button>;
}

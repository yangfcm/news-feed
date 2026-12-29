"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { useAuthUser } from "@/hooks/use-auth-user";

/** The home page's way in: sign in or sign up, or, once signed in, on to the account page. */
export function AuthStatus() {
  const user = useAuthUser();

  if (user === undefined)
    return <p className="text-sm text-muted-foreground">Loading…</p>;

  if (user === null) {
    return (
      <div className="flex flex-col gap-2">
        <Link href="/signin/" className={buttonVariants({ size: "lg" })}>
          Sign in
        </Link>
        <Link
          href="/signup/"
          className={buttonVariants({ size: "lg", variant: "outline" })}
        >
          Create an account
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Signed in as <span className="font-medium">{user.email}</span>.
      </p>
      <Link href="/account/" className={buttonVariants({ size: "lg" })}>
        Go to your account
      </Link>
    </div>
  );
}

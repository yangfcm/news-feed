"use client";

import Link from "next/link";
import { signOut } from "firebase/auth";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuthUser } from "@/hooks/use-auth-user";
import { getFirebaseAuth } from "@/lib/firebase";

/** Who is signed in, for the home page. Lesson 7 moves this to a page of its own. */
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
      <p className="text-muted-foreground">
        {user.emailVerified
          ? "Your email is verified."
          : "Your email isn't verified yet. Check your inbox for the link."}
      </p>
      <Button
        size="lg"
        variant="outline"
        onClick={() => void signOut(getFirebaseAuth()!)}
      >
        Sign out
      </Button>
    </div>
  );
}

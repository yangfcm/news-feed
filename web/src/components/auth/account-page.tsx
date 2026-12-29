"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { useAuthUser } from "@/hooks/use-auth-user";
import { fetchAccount, type AccountResult } from "@/lib/account";
import { getFirebaseAuth } from "@/lib/firebase";

/**
 * Where a signed-in user lands. It asks the Worker for the user, which makes them in D1 on their
 * first visit, and for now only says who is signed in.
 */
export function AccountPage() {
  const router = useRouter();
  const user = useAuthUser();
  const [result, setResult] = useState<AccountResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user === undefined) return;
    if (user === null) {
      router.replace("/signin/");
      return;
    }
    let cancelled = false;
    (async () => {
      // Verified in another tab? This tab only knows after a reload, and its token after a refresh.
      let refreshed = false;
      if (!user.emailVerified) {
        await user.reload().catch(() => {});
        refreshed = true;
        if (!user.emailVerified) {
          router.replace("/verify-email/");
          return;
        }
      }
      let next = await fetchAccount(user, { refreshToken: refreshed });
      // The token may still predate the verification; one refresh settles it.
      if (!next.ok && next.error === "email_not_verified" && !refreshed)
        next = await fetchAccount(user, { refreshToken: true });
      if (cancelled) return;
      if (!next.ok && next.error === "email_not_verified")
        router.replace("/verify-email/");
      else setResult(next);
    })();
    // A newer run of this effect, or leaving the page, makes this run's answer stale.
    return () => {
      cancelled = true;
    };
  }, [user, router, attempt]);

  async function onSignOut() {
    const auth = getFirebaseAuth();
    if (auth) await signOut(auth);
    router.replace("/signin/");
  }

  const signOutButton = (
    <Button size="lg" variant="outline" onClick={() => void onSignOut()}>
      Sign out
    </Button>
  );

  if (!user || !result)
    return <AuthShell title="Your account" description="Loading…" />;

  if (result.ok) {
    return (
      <AuthShell
        title="You're signed in"
        description={
          <>
            Signed in as{" "}
            <span className="font-medium text-foreground">
              {result.account.email}
            </span>
            .
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Your account is ready. More is coming here soon.
        </p>
        {signOutButton}
      </AuthShell>
    );
  }

  if (result.error === "email_in_use") {
    return (
      <AuthShell title="Email already in use">
        <p className="text-sm text-muted-foreground">
          Another account on this site already uses this email address.
        </p>
        {signOutButton}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Couldn't load your account">
      <p className="text-sm text-muted-foreground">
        Something went wrong reaching the server. Try again in a moment.
      </p>
      <Button
        size="lg"
        onClick={() => {
          setResult(null);
          setAttempt((n) => n + 1);
        }}
      >
        Try again
      </Button>
      {signOutButton}
    </AuthShell>
  );
}

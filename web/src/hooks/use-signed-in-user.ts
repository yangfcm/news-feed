"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { User } from "firebase/auth";
import { useAuthUser } from "@/hooks/use-auth-user";

/** The signed-in user, or undefined until there is one; nobody signed in goes to the sign-in page. */
export function useSignedInUser(): User | undefined {
  const router = useRouter();
  const user = useAuthUser();
  useEffect(() => {
    if (user === null) router.replace("/signin/");
  }, [user, router]);
  return user ?? undefined;
}

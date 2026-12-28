"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";
import { authConfigured } from "@/lib/firebase-config";

/**
 * The signed-in Firebase user: undefined while Firebase restores the session from the browser,
 * then the user, or null when nobody is signed in. Always null when sign-in isn't configured.
 * The first value is the same in the build and in the browser, so the page hydrates cleanly.
 */
export function useAuthUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(
    authConfigured ? undefined : null,
  );

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (auth) {
      return onAuthStateChanged(auth, setUser);
    }
  }, []);

  return user;
}

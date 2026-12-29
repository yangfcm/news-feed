// Helpers for the account pages: Firebase errors in plain words, the verification and password
// reset emails, and the site's own record of the user from the Worker's GET /api/me.

import { FirebaseError } from "firebase/app";
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  type User,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";

/** A sentence for the reader for a Firebase Auth error. */
export function authErrorMessage(err: unknown): string {
  const code = err instanceof FirebaseError ? err.code : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "The email or password is incorrect.";
    case "auth/invalid-email":
      return "That doesn't look like an email address.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Sign in instead.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "Choose a stronger password.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "Couldn't reach the sign-in service. Check your connection and try again.";
    default:
      return "Something went wrong. Try again.";
  }
}

/**
 * Send the verification email. Its link comes back to `path` on this site, but Firebase only
 * allows that for its authorized domains; for any other domain, send the email without it.
 */
export async function sendVerification(
  user: User,
  path = "/account/",
): Promise<void> {
  try {
    await sendEmailVerification(user, {
      url: new URL(path, window.location.origin).toString(),
    });
  } catch (err) {
    const code = err instanceof FirebaseError ? err.code : "";
    if (
      code !== "auth/unauthorized-continue-uri" &&
      code !== "auth/invalid-continue-uri"
    )
      throw err;
    await sendEmailVerification(user);
  }
}

/** As sendVerification, for the password reset email; its link comes back to the sign-in page. */
export async function sendPasswordReset(
  email: string,
  path = "/signin/",
): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error("Sign-in isn't configured");
  try {
    await sendPasswordResetEmail(auth, email, {
      url: new URL(path, window.location.origin).toString(),
    });
  } catch (err) {
    const code = err instanceof FirebaseError ? err.code : "";
    if (
      code !== "auth/unauthorized-continue-uri" &&
      code !== "auth/invalid-continue-uri"
    )
      throw err;
    await sendPasswordResetEmail(auth, email);
  }
}

/** The site's own record of a user, as GET /api/me returns it. */
export type Account = {
  id: string;
  email: string;
  createdAt: string;
};

export type AccountResult =
  | { ok: true; account: Account }
  | { ok: false; error: "email_not_verified" | "email_in_use" | "unavailable" };

/** Where the API is: the same origin, unless NEXT_PUBLIC_API_ORIGIN points `npm run dev` at `npm run dev:api`. */
export const API_ORIGIN =
  process.env.NODE_ENV === "development"
    ? (process.env.NEXT_PUBLIC_API_ORIGIN ?? "")
    : "";

/**
 * Ask the Worker for the signed-in user, sending their Firebase ID token. The Worker checks the
 * token and makes the user in D1 on their first visit. `refreshToken` asks Firebase for a new
 * token first, which is needed right after the email is verified: the old token still says it isn't.
 */
export async function fetchAccount(
  user: User,
  { refreshToken = false } = {},
): Promise<AccountResult> {
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}/api/me`, {
      headers: {
        Authorization: `Bearer ${await user.getIdToken(refreshToken)}`,
      },
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "unavailable" };
  }
  const body = (await response.json().catch(() => null)) as {
    user?: Account;
    error?: string;
  } | null;
  if (response.ok && body?.user) return { ok: true, account: body.user };
  if (body?.error === "email_not_verified" || body?.error === "email_in_use")
    return { ok: false, error: body.error };
  return { ok: false, error: "unavailable" };
}

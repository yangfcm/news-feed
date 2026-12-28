// Helpers for the account pages: Firebase errors in plain words, and the verification email.

import { FirebaseError } from "firebase/app";
import { sendEmailVerification, type User } from "firebase/auth";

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
export async function sendVerification(user: User, path = "/"): Promise<void> {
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

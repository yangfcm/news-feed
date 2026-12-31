// Calling the Worker's API as the signed-in user.

import type { User } from "firebase/auth";
import { API_ORIGIN } from "@/lib/account";

/** A request the API refused, or couldn't answer: a code, and a sentence for the reader. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A sentence for each refusal. The feed errors use the server's own, which names the address. */
function messageFor(code: string, serverMessage: unknown): string {
  switch (code) {
    case "invalid_url":
      return "That isn't a web address.";
    case "not_a_feed":
    case "fetch_failed":
    case "youtube_failed":
      return typeof serverMessage === "string"
        ? serverMessage
        : "Couldn't read that address.";
    case "youtube_not_configured":
      return "Adding YouTube channels isn't set up on this site yet.";
    case "invalid_categories":
      return "Categories are up to 20 names of up to 40 characters each.";
    case "invalid_title":
      return "A name is up to 100 characters.";
    case "not_subscribed":
      return "You don't follow this source any more. Reload the page.";
    case "email_in_use":
      return "Another account on this site already uses this email address.";
    case "invalid_date":
      return "That isn't a date.";
    default:
      return "Something went wrong. Try again.";
  }
}

/**
 * Call the API at `path`, such as /api/subscriptions, with the user's Firebase ID token, and
 * return the JSON answer; an ApiError when it fails.
 */
export async function apiRequest<T>(
  user: User,
  path: string,
  { method = "GET", body }: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}${path}`, {
      method,
      headers: {
        // getIdToken() gives the cached token, or a new one when it is about to expire.
        Authorization: `Bearer ${await user.getIdToken()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      "unavailable",
      "Couldn't reach the server. Check your connection and try again.",
    );
  }
  if (response.status === 204) return undefined as T;
  const json = (await response.json().catch(() => null)) as {
    error?: unknown;
    message?: unknown;
  } | null;
  if (!response.ok) {
    const code = typeof json?.error === "string" ? json.error : "unavailable";
    throw new ApiError(code, messageFor(code, json?.message));
  }
  return json as T;
}

/** The error's sentence for the reader. */
export function errorMessage(err: unknown): string {
  return err instanceof ApiError
    ? err.message
    : "Something went wrong. Try again.";
}

// The signed-in user's subscriptions, through the Worker's /api/subscriptions.

import type { User } from "firebase/auth";
import { API_ORIGIN } from "@/lib/account";

export type SourceType = "Blog" | "Podcast" | "YouTube";

/** A subscription, as the API returns it. */
export type Subscription = {
  feedId: string;
  slug: string;
  type: SourceType;
  /** What is fetched. */
  url: string;
  /** The name to show: the user's own, else the source's. */
  title: string;
  /** The source's own name. */
  sourceTitle: string;
  /** The user's own name, if they gave one. */
  customTitle: string | null;
  siteUrl: string | null;
  imageUrl: string | null;
  categories: string[];
  subscribedAt: string;
  /** When the source was last fetched; null until it first has been. */
  fetchedAt: string | null;
  /** Why the last fetch failed, if it did. */
  lastError: string | null;
};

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
    default:
      return "Something went wrong. Try again.";
  }
}

/** Call /api/subscriptions with the user's Firebase ID token, and return the JSON answer. */
async function request<T>(
  user: User,
  path: string,
  { method = "GET", body }: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}/api/subscriptions${path}`, {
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

export async function listSubscriptions(user: User): Promise<Subscription[]> {
  return (await request<{ subscriptions: Subscription[] }>(user, ""))
    .subscriptions;
}

/** Follow the source at `url`: a feed, a web page that names one, or a YouTube channel. */
export async function addSubscription(
  user: User,
  url: string,
  categories: string[],
): Promise<Subscription> {
  return (
    await request<{ subscription: Subscription }>(user, "", {
      method: "POST",
      body: { url, categories },
    })
  ).subscription;
}

/** Change the name (null: the source's own) or the categories. */
export async function updateSubscription(
  user: User,
  feedId: string,
  changes: { title?: string | null; categories?: string[] },
): Promise<Subscription> {
  return (
    await request<{ subscription: Subscription }>(
      user,
      `/${encodeURIComponent(feedId)}`,
      { method: "PATCH", body: changes },
    )
  ).subscription;
}

export async function removeSubscription(
  user: User,
  feedId: string,
): Promise<void> {
  await request<void>(user, `/${encodeURIComponent(feedId)}`, {
    method: "DELETE",
  });
}

/** Categories typed as text: separated by commas, English or Chinese, or 、. */
export function parseCategories(text: string): string[] {
  return text
    .split(/[,，、]/)
    .map((name) => name.trim())
    .filter(Boolean);
}

/** The error's sentence for the reader. */
export function errorMessage(err: unknown): string {
  return err instanceof ApiError
    ? err.message
    : "Something went wrong. Try again.";
}

/** Subscriptions in the order the API lists them: by name, ignoring case. */
export function sortByTitle(list: Subscription[]): Subscription[] {
  return [...list].sort((a, b) =>
    a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
  );
}

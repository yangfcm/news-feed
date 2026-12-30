// The signed-in user's subscriptions, through the Worker's /api/subscriptions.

import type { User } from "firebase/auth";
import { apiRequest } from "@/lib/api";

export { ApiError, errorMessage } from "@/lib/api";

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
  /** How many items the source has. */
  itemCount: number;
  /** When its newest item was published; null when it has none yet. */
  latestItemAt: string | null;
};

/** Call /api/subscriptions, with `path` after it. */
function request<T>(
  user: User,
  path: string,
  options?: { method?: string; body?: unknown },
): Promise<T> {
  return apiRequest<T>(user, `/api/subscriptions${path}`, options);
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

/** Subscriptions in the order the API lists them: by name, ignoring case. */
export function sortByTitle(list: Subscription[]): Subscription[] {
  return [...list].sort((a, b) =>
    a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
  );
}

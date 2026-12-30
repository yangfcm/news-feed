// Reading items: the calendar, a day, and a source's items, through the Worker's read APIs.
// Days are the reader's: each request says which time zone the browser is in.

import type { User } from "firebase/auth";
import { apiRequest } from "@/lib/api";
import type { SourceType } from "@/lib/subscriptions";

/** An item, as the API returns it, with its source as the user follows it. */
export type Item = {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  excerpt: string | null;
  imageUrl: string | null;
  audioUrl: string | null;
  videoId: string | null;
  /** Seconds. */
  duration: number | null;
  source: {
    feedId: string;
    slug: string;
    /** The user's name for it, else its own. */
    title: string;
    type: SourceType;
    siteUrl: string | null;
    /** The user's categories for it. */
    categories: string[];
  };
};

export type CalendarMonth = {
  /** The days that have items, each with how many. */
  days: { date: string; count: number }[];
  /** The date of the newest item of all; null when there are none. */
  latest: string | null;
};

export type Day = {
  date: string;
  /** Newest first. */
  items: Item[];
  /** The nearest days before and after with items; null when there are none. */
  previous: string | null;
  next: string | null;
};

export type SourcePage = {
  source: {
    feedId: string;
    slug: string;
    title: string;
    sourceTitle: string;
    type: SourceType;
    url: string;
    siteUrl: string | null;
    imageUrl: string | null;
    categories: string[];
  };
  /** Newest first. */
  items: Item[];
  /** Pass as `before` for the next page; null on the last page. */
  next: string | null;
};

/** The browser's time zone, such as Australia/Sydney. */
export function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

// Answers kept for a few minutes, so going back to a day or a month shows it at once. Items
// only arrive with a fetch, twice a day, so a few minutes old is as good as new.
const KEEP_FOR = 5 * 60_000;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();

function cached<T>(user: User, path: string): Promise<T> {
  const key = `${user.uid} ${path}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_FOR) return hit.value as Promise<T>;
  const value = apiRequest<T>(user, path);
  cache.set(key, { at: Date.now(), value });
  // A failure isn't kept: the next try asks again.
  value.catch(() => cache.delete(key));
  return value;
}

/** Forget every answer, such as after the subscriptions change. */
export function clearItemCache() {
  cache.clear();
}

/** How many items each day from `from` up to, not including, `to` has: at most 42 days. */
export function getCalendar(user: User, from: string, to: string): Promise<CalendarMonth> {
  const query = new URLSearchParams({ from, to, tz: timeZone() });
  return cached(user, `/api/calendar?${query}`);
}

export function getDay(user: User, date: string): Promise<Day> {
  return cached(user, `/api/days/${date}?${new URLSearchParams({ tz: timeZone() })}`);
}

/** A page of a source's items: the first, or the one after the cursor `before`. */
export function getSourceItems(user: User, slug: string, before?: string): Promise<SourcePage> {
  const query = before ? `?${new URLSearchParams({ before })}` : "";
  return cached(user, `/api/sources/${encodeURIComponent(slug)}/items${query}`);
}

/** A day's page on this site. */
export function dayHref(date: string): string {
  return `/?date=${date}`;
}

/** A source's page on this site. */
export function sourceHref(slug: string): string {
  return `/source/?slug=${encodeURIComponent(slug)}`;
}

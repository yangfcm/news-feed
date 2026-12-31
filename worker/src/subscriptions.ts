// A user's subscriptions: the sources they follow, each with their own name and categories.
//
//   GET    /api/subscriptions          The user's subscriptions, by name.
//   POST   /api/subscriptions          Follow a source: { url, categories? }. 201 when new, 200 when
//                                      already followed. The address may be a feed, a web page that
//                                      names one, or a YouTube channel.
//   PATCH  /api/subscriptions/:feedId  Change { title?, categories? }. title null: the source's own.
//   DELETE /api/subscriptions/:feedId  Stop following. The source and its items stay, for others.

import { isStale } from "../../shared/stale.ts";
import { isoSeconds } from "./helper.ts";
import { error, json, readJsonObject } from "./http.ts";
import { findOrCreateFeed, type FeedDeps, type FeedError, type FeedType } from "./feeds.ts";

export const MAX_CATEGORIES = 20;
export const MAX_CATEGORY_LENGTH = 40;
export const MAX_TITLE_LENGTH = 100;

export type Subscription = {
  feedId: string;
  slug: string;
  type: FeedType;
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
  /** When the fetcher last fetched the source; null until it first has. */
  fetchedAt: string | null;
  /** Why the last fetch failed, if it did. */
  lastError: string | null;
  /** How many items the source has. */
  itemCount: number;
  /** When its newest item was published; null when it has none yet. */
  latestItemAt: string | null;
};

type Row = {
  feed_id: string;
  slug: string;
  type: FeedType;
  url: string;
  custom_title: string | null;
  source_title: string;
  site_url: string | null;
  image_url: string | null;
  categories: string;
  created_at: string;
  fetched_at: string | null;
  last_error: string | null;
  item_count: number;
  latest_item_at: string | null;
};

const SELECT = `SELECT s.feed_id, f.slug, f.type, f.url, s.title AS custom_title, f.title AS source_title, f.site_url,
  f.image_url, s.categories, s.created_at, f.fetched_at, f.last_error,
  (SELECT count(*) FROM items WHERE feed_id = f.id) AS item_count,
  (SELECT max(published_at) FROM items WHERE feed_id = f.id) AS latest_item_at
  FROM subscriptions s JOIN feeds f ON f.id = s.feed_id`;

/** Categories as stored, a JSON list; none when it can't be read, rather than failing. */
export function categoriesOf(stored: string): string[] {
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === "string") : [];
  } catch {
    return [];
  }
}

function toSubscription(row: Row): Subscription {
  const categories = categoriesOf(row.categories);
  return {
    feedId: row.feed_id,
    slug: row.slug,
    type: row.type,
    url: row.url,
    title: row.custom_title ?? row.source_title,
    sourceTitle: row.source_title,
    customTitle: row.custom_title,
    siteUrl: row.site_url,
    imageUrl: row.image_url,
    categories,
    subscribedAt: row.created_at,
    fetchedAt: row.fetched_at,
    lastError: row.last_error,
    itemCount: row.item_count,
    latestItemAt: row.latest_item_at,
  };
}

/**
 * Categories as sent: a list of names, each trimmed, none empty or too long, without repeats
 * (whatever their case; the first spelling wins). Null when the value isn't such a list.
 */
export function readCategories(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_CATEGORIES) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return null;
    const name = item.trim().replace(/\s+/g, " ");
    if (!name || Array.from(name).length > MAX_CATEGORY_LENGTH) return null;
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** A custom name as sent: trimmed, null for none. Undefined when the value can't be one. */
export function readTitle(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) return null;
  return Array.from(title).length > MAX_TITLE_LENGTH ? undefined : title;
}

const STATUS: Record<FeedError["error"], number> = {
  invalid_url: 400,
  fetch_failed: 502,
  not_a_feed: 422,
  youtube_not_configured: 503,
  youtube_failed: 502,
};

function one(db: D1Database, userId: string, feedId: string): Promise<Row | null> {
  return db.prepare(`${SELECT} WHERE s.user_id = ?1 AND s.feed_id = ?2`).bind(userId, feedId).first<Row>();
}

export async function listSubscriptions(db: D1Database, userId: string, cors: Record<string, string> | null): Promise<Response> {
  const { results } = await db
    .prepare(`${SELECT} WHERE s.user_id = ?1 ORDER BY lower(coalesce(s.title, f.title))`)
    .bind(userId)
    .all<Row>();
  return json({ subscriptions: results.map(toSubscription) }, 200, cors);
}

export async function addSubscription(
  request: Request,
  db: D1Database,
  userId: string,
  deps: FeedDeps,
  cors: Record<string, string> | null,
  /** Called when the source followed is new, or its items are out of date. */
  onStaleSource?: () => void,
): Promise<Response> {
  const body = await readJsonObject(request);
  if (!body || typeof body.url !== "string") return error(400, "invalid_body", "Send { url, categories? }.", cors);
  const categories = body.categories === undefined ? [] : readCategories(body.categories);
  if (!categories) return error(400, "invalid_categories", `Categories are a list of up to ${MAX_CATEGORIES} names.`, cors);

  const found = await findOrCreateFeed(db, body.url, deps);
  if ("error" in found) return error(STATUS[found.error.error], found.error.error, found.error.message, cors);

  // Following it already: answer with the subscription as it is, categories untouched.
  const now = deps.now ?? new Date();
  const result = await db
    .prepare("INSERT INTO subscriptions (user_id, feed_id, categories, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING")
    .bind(userId, found.feed.id, JSON.stringify(categories), isoSeconds(now))
    .run();
  if (result.meta.changes && isStale(found.feed.fetched_at, now)) onStaleSource?.();
  const row = await one(db, userId, found.feed.id);
  return json({ subscription: toSubscription(row!) }, result.meta.changes ? 201 : 200, cors);
}

export async function updateSubscription(
  request: Request,
  db: D1Database,
  userId: string,
  feedId: string,
  cors: Record<string, string> | null,
): Promise<Response> {
  const body = await readJsonObject(request);
  if (!body) return error(400, "invalid_body", "Send { title?, categories? }.", cors);
  const sets: string[] = [];
  const values: (string | null)[] = [];
  if ("title" in body) {
    const title = readTitle(body.title);
    if (title === undefined) return error(400, "invalid_title", `A name is up to ${MAX_TITLE_LENGTH} characters, or null.`, cors);
    sets.push(`title = ?${values.push(title)}`);
  }
  if ("categories" in body) {
    const categories = readCategories(body.categories);
    if (!categories) return error(400, "invalid_categories", `Categories are a list of up to ${MAX_CATEGORIES} names.`, cors);
    sets.push(`categories = ?${values.push(JSON.stringify(categories))}`);
  }
  if (!sets.length) return error(400, "invalid_body", "Send { title?, categories? }.", cors);

  const result = await db
    .prepare(`UPDATE subscriptions SET ${sets.join(", ")} WHERE user_id = ?${values.length + 1} AND feed_id = ?${values.length + 2}`)
    .bind(...values, userId, feedId)
    .run();
  if (!result.meta.changes) return error(404, "not_subscribed", undefined, cors);
  return json({ subscription: toSubscription((await one(db, userId, feedId))!) }, 200, cors);
}

export async function removeSubscription(db: D1Database, userId: string, feedId: string, cors: Record<string, string> | null): Promise<Response> {
  const result = await db.prepare("DELETE FROM subscriptions WHERE user_id = ?1 AND feed_id = ?2").bind(userId, feedId).run();
  if (!result.meta.changes) return error(404, "not_subscribed", undefined, cors);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", ...cors } });
}

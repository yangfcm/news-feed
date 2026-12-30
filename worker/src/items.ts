// Reading items: only ever from the sources the user follows.
//
//   GET /api/calendar?from=&to=&tz=     How many items each day has, from `from` up to but not
//                                       including `to` (YYYY-MM-DD, at most 42 days), and the newest
//                                       item's date.
//   GET /api/days/:date?tz=             A day's items, newest first, and the nearest days before
//                                       and after it that have any.
//   GET /api/sources/:slug/items?before=&limit=
//                                       A source's items, newest first, a page at a time.
//
// Days are the reader's: tz is the browser's time zone, such as Australia/Sydney; UTC if missing.

import { addDays, daysBetween, isDate, isTimeZone, localDate, startOfDay, toIso } from "./dates.ts";
import { error, json } from "./http.ts";
import { categoriesOf } from "./subscriptions.ts";
import type { FeedType } from "./feeds.ts";

type Cors = Record<string, string> | null;

/** The most days one calendar request covers: six weeks, a month as a calendar shows it. */
export const MAX_CALENDAR_DAYS = 42;
/** The most items a day returns. */
export const MAX_DAY_ITEMS = 500;
export const DEFAULT_PAGE = 12;
export const MAX_PAGE = 50;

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
    type: FeedType;
    siteUrl: string | null;
    /** The user's categories for it. */
    categories: string[];
  };
};

type ItemRow = {
  id: string;
  title: string;
  url: string;
  published_at: string;
  excerpt: string | null;
  image_url: string | null;
  audio_url: string | null;
  video_id: string | null;
  duration: number | null;
  feed_id: string;
  slug: string;
  source_title: string;
  type: FeedType;
  site_url: string | null;
  categories: string;
};

/** An item with its source, as the user follows it. */
const ITEM_SELECT = `SELECT i.id, i.title, i.url, i.published_at, i.excerpt, i.image_url, i.audio_url, i.video_id,
  i.duration, f.id AS feed_id, f.slug, coalesce(s.title, f.title) AS source_title, f.type, f.site_url, s.categories
  FROM subscriptions s JOIN feeds f ON f.id = s.feed_id JOIN items i ON i.feed_id = s.feed_id`;

function toItem(row: ItemRow): Item {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    publishedAt: row.published_at,
    excerpt: row.excerpt,
    imageUrl: row.image_url,
    audioUrl: row.audio_url,
    videoId: row.video_id,
    duration: row.duration,
    source: {
      feedId: row.feed_id,
      slug: row.slug,
      title: row.source_title,
      type: row.type,
      siteUrl: row.site_url,
      categories: categoriesOf(row.categories),
    },
  };
}

/** The time zone asked for, UTC when none; null when it isn't one. */
function timeZoneOf(url: URL): string | null {
  const tz = url.searchParams.get("tz") ?? "UTC";
  return isTimeZone(tz) ? tz : null;
}

/**
 * The newest (or oldest) item time before (or from) a moment, across the user's sources. Asked
 * per source, so each is one step down its index, however many items it has.
 */
async function nearest(db: D1Database, userId: string, direction: "before" | "from", moment?: string): Promise<string | null> {
  const inner =
    direction === "before"
      ? `SELECT max(published_at) FROM items WHERE feed_id = s.feed_id${moment ? " AND published_at < ?2" : ""}`
      : "SELECT min(published_at) FROM items WHERE feed_id = s.feed_id AND published_at >= ?2";
  const outer = direction === "before" ? "max" : "min";
  const statement = db.prepare(`SELECT ${outer}(t) AS t FROM (SELECT (${inner}) AS t FROM subscriptions s WHERE s.user_id = ?1)`);
  const row = await (moment ? statement.bind(userId, moment) : statement.bind(userId)).first<{ t: string | null }>();
  return row?.t ?? null;
}

export async function calendar(url: URL, db: D1Database, userId: string, cors: Cors): Promise<Response> {
  const tz = timeZoneOf(url);
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  if (!tz) return error(400, "invalid_time_zone", undefined, cors);
  if (!isDate(from) || !isDate(to) || daysBetween(from, to) < 1 || daysBetween(from, to) > MAX_CALENDAR_DAYS)
    return error(400, "invalid_range", `from and to are dates, YYYY-MM-DD, 1 to ${MAX_CALENDAR_DAYS} days apart.`, cors);

  // Each local day's start, as a UTC moment: bounds[k] is when dates[k] begins.
  const span = daysBetween(from, to);
  const dates = Array.from({ length: span + 1 }, (_, k) => addDays(from, k));
  const bounds = dates.map((date) => startOfDay(tz, date));

  // Counted in quarter hours of UTC, then each quarter put on its local day. Every time zone's
  // offset is a whole number of quarter hours, so no quarter straddles two local days.
  const { results } = await db
    .prepare(
      `SELECT substr(i.published_at, 1, 13) AS hour, CAST(substr(i.published_at, 15, 2) AS INTEGER) / 15 AS quarter,
         count(*) AS n
       FROM subscriptions s JOIN items i ON i.feed_id = s.feed_id
       WHERE s.user_id = ?1 AND i.published_at >= ?2 AND i.published_at < ?3
       GROUP BY hour, quarter`,
    )
    .bind(userId, toIso(bounds[0]), toIso(bounds[span]))
    .all<{ hour: string; quarter: number; n: number }>();

  const counts = new Map<string, number>();
  for (const { hour, quarter, n } of results) {
    const moment = Date.parse(`${hour}:00:00Z`) + quarter * 15 * 60_000;
    // The last day that starts at or before the moment, found by halving.
    let low = 0;
    let high = span - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (bounds[mid] <= moment) low = mid;
      else high = mid - 1;
    }
    counts.set(dates[low], (counts.get(dates[low]) ?? 0) + n);
  }
  const days = [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, count]) => ({ date, count }));
  const latest = await nearest(db, userId, "before");
  return json({ days, latest: latest ? localDate(tz, Date.parse(latest)) : null }, 200, cors);
}

export async function day(url: URL, db: D1Database, userId: string, date: string, cors: Cors): Promise<Response> {
  const tz = timeZoneOf(url);
  if (!tz) return error(400, "invalid_time_zone", undefined, cors);
  if (!isDate(date)) return error(400, "invalid_date", "A date is YYYY-MM-DD.", cors);

  const start = toIso(startOfDay(tz, date));
  const end = toIso(startOfDay(tz, addDays(date, 1)));
  const [{ results }, before, after] = await Promise.all([
    db
      .prepare(`${ITEM_SELECT} WHERE s.user_id = ?1 AND i.published_at >= ?2 AND i.published_at < ?3
                ORDER BY i.published_at DESC, i.id DESC LIMIT ${MAX_DAY_ITEMS}`)
      .bind(userId, start, end)
      .all<ItemRow>(),
    nearest(db, userId, "before", start),
    nearest(db, userId, "from", end),
  ]);
  return json(
    {
      date,
      items: results.map(toItem),
      previous: before ? localDate(tz, Date.parse(before)) : null,
      next: after ? localDate(tz, Date.parse(after)) : null,
    },
    200,
    cors,
  );
}

const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)_([\w-]{1,64})$/;

export async function sourceItems(url: URL, db: D1Database, userId: string, slug: string, cors: Cors): Promise<Response> {
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam === null ? DEFAULT_PAGE : Number(limitParam);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) return error(400, "invalid_limit", `limit is 1 to ${MAX_PAGE}.`, cors);
  const before = url.searchParams.get("before");
  const cursor = before === null ? null : CURSOR.exec(before);
  if (before !== null && !cursor) return error(400, "invalid_cursor", undefined, cors);

  const source = await db
    .prepare(
      `SELECT f.id, f.slug, coalesce(s.title, f.title) AS title, f.title AS source_title, f.type, f.url, f.site_url,
         f.image_url, s.categories
       FROM subscriptions s JOIN feeds f ON f.id = s.feed_id WHERE s.user_id = ?1 AND f.slug = ?2`,
    )
    .bind(userId, slug)
    .first<{ id: string; slug: string; title: string; source_title: string; type: FeedType; url: string; site_url: string | null; image_url: string | null; categories: string }>();
  if (!source) return error(404, "not_subscribed", undefined, cors);

  // A page is the items older than the cursor: the last item of the page before, by time and
  // then id, so items published in the same second are neither skipped nor shown twice.
  // One more than the page is asked for, to know whether there is a next page.
  const [published, id] = cursor ? [cursor[1], cursor[2]] : ["9999-12-31T23:59:59Z", ""];
  const { results } = await db
    .prepare(`${ITEM_SELECT} WHERE s.user_id = ?1 AND i.feed_id = ?2 AND (i.published_at, i.id) < (?3, ?4)
              ORDER BY i.published_at DESC, i.id DESC LIMIT ?5`)
    .bind(userId, source.id, published, id, limit + 1)
    .all<ItemRow>();
  const page = results.slice(0, limit);
  const last = page.at(-1);
  return json(
    {
      source: {
        feedId: source.id,
        slug: source.slug,
        title: source.title,
        sourceTitle: source.source_title,
        type: source.type,
        url: source.url,
        siteUrl: source.site_url,
        imageUrl: source.image_url,
        categories: categoriesOf(source.categories),
      },
      items: page.map(toItem),
      next: results.length > limit && last ? `${last.published_at}_${last.id}` : null,
    },
    200,
    cors,
  );
}

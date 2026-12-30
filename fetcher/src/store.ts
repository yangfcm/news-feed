// The fetcher's reads and writes: which sources to fetch, which of their items are new, and the
// statements that store new items and how each fetch went.

import { MAX_PARAMS, type Database, type Param, type Statement } from "./db.ts";
import type { ParsedFeed, ParsedItem } from "./parse.ts";
import { isoSeconds } from "./text.ts";

export type FeedToFetch = {
  id: string;
  type: "Blog" | "Podcast" | "YouTube";
  url: string;
  title: string;
  youtube_channel: string | null;
  etag: string | null;
  last_modified: string | null;
  fetched_at: string | null;
  error_count: number;
};

const HOUR = 3600_000;

/**
 * The sources someone follows. A source nobody follows any more is left alone: its items stay,
 * and fetching starts again if someone follows it.
 */
export function followedFeeds(db: Database): Promise<FeedToFetch[]> {
  return db.all<FeedToFetch>(
    `SELECT id, type, url, title, youtube_channel, etag, last_modified, fetched_at, error_count
     FROM feeds f WHERE EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = f.id)
     ORDER BY fetched_at IS NOT NULL, fetched_at`,
  );
}

/**
 * Whether a source is due. One that keeps failing is tried less and less often: after 3 failures
 * in a row every 12 hours, then 24, 48, 96, and at most once a week. A source never fetched, or
 * fetched fine last time, is always due. Runs don't start on the minute, hence the 10 minutes' slack.
 */
export function isDue(
  feed: Pick<FeedToFetch, "fetched_at" | "error_count">,
  now: Date,
): boolean {
  if (feed.error_count < 3 || !feed.fetched_at) return true;
  const wait =
    Math.min(6 * HOUR * 2 ** (feed.error_count - 2), 7 * 24 * HOUR) - HOUR / 6;
  return now.getTime() - Date.parse(feed.fetched_at) >= wait;
}

/** Which of these guids the source's stored items already have. */
export async function knownGuids(
  db: Database,
  feedId: string,
  guids: string[],
): Promise<Set<string>> {
  const known = new Set<string>();
  const chunk = MAX_PARAMS - 1;
  for (let i = 0; i < guids.length; i += chunk) {
    const part = guids.slice(i, i + chunk);
    const rows = await db.all<{ guid: string }>(
      `SELECT guid FROM items WHERE feed_id = ? AND guid IN (${part.map(() => "?").join(", ")})`,
      [feedId, ...part],
    );
    for (const row of rows) known.add(row.guid);
  }
  return known;
}

const ITEM_COLUMNS = [
  "id",
  "feed_id",
  "guid",
  "title",
  "url",
  "published_at",
  "excerpt",
  "image_url",
  "audio_url",
  "video_id",
  "duration",
  "created_at",
] as const;

/** Statements that store items, as many to a statement as D1's parameter limit allows. */
export function insertItems(
  feedId: string,
  items: ParsedItem[],
  now: Date,
): Statement[] {
  const perStatement = Math.floor(MAX_PARAMS / ITEM_COLUMNS.length);
  const created = isoSeconds(now);
  const statements: Statement[] = [];
  for (let i = 0; i < items.length; i += perStatement) {
    const part = items.slice(i, i + perStatement);
    const row = `(${ITEM_COLUMNS.map(() => "?").join(", ")})`;
    const params: Param[] = part.flatMap((item) => [
      crypto.randomUUID(),
      feedId,
      item.guid,
      item.title,
      item.url,
      item.publishedAt,
      item.excerpt,
      item.imageUrl,
      item.audioUrl,
      item.videoId,
      item.duration,
      created,
    ]);
    statements.push({
      // Two runs at once both storing an item: the second leaves it be.
      sql: `INSERT INTO items (${ITEM_COLUMNS.join(", ")}) VALUES ${part.map(() => row).join(", ")}
            ON CONFLICT (feed_id, guid) DO NOTHING`,
      params,
    });
  }
  return statements;
}

/**
 * A fetch that worked. With the parsed feed, the source's details are refreshed where it gives
 * them; without (the feed hadn't changed), only the time. Validators are kept for next time.
 */
export function markFetched(
  feedId: string,
  now: Date,
  {
    feed,
    etag = null,
    lastModified = null,
  }: {
    feed?: ParsedFeed;
    etag?: string | null;
    lastModified?: string | null;
  } = {},
): Statement {
  return {
    sql: `UPDATE feeds SET fetched_at = ?, last_error = NULL, error_count = 0,
            etag = coalesce(?, etag), last_modified = coalesce(?, last_modified),
            title = coalesce(?, title), site_url = coalesce(?, site_url), image_url = coalesce(?, image_url)
          WHERE id = ?`,
    params: [
      isoSeconds(now),
      etag,
      lastModified,
      feed?.title || null,
      feed?.siteUrl ?? null,
      feed?.imageUrl ?? null,
      feedId,
    ],
  };
}

/** A fetch that failed: why, and one more failure in a row. */
export function markFailed(
  feedId: string,
  message: string,
  now: Date,
): Statement {
  return {
    sql: "UPDATE feeds SET fetched_at = ?, last_error = ?, error_count = error_count + 1 WHERE id = ?",
    params: [isoSeconds(now), message.slice(0, 300), feedId],
  };
}

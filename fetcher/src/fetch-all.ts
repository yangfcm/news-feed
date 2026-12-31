// One run of the fetcher: every followed source that is due, a few at a time. Each source's new
// items and its status are written together, in one request to the database.

import { isStale } from "../../shared/stale.ts";
import type { Database } from "./db.ts";
import { fetchSource, SkipError } from "./fetch-source.ts";
import {
  followedFeeds,
  insertItems,
  isDue,
  knownGuids,
  markFailed,
  markFetched,
  type FeedToFetch,
} from "./store.ts";
import { isoSeconds } from "./text.ts";

/** How many sources are fetched at once. */
const CONCURRENCY = 6;

export type Outcome = {
  /** The source's id and name. */
  id: string;
  title: string;
  result: "added" | "unchanged" | "not_modified" | "failed" | "skipped";
  /** How many new items were stored. */
  added: number;
  error?: string;
};

export type RunOptions = {
  fetch?: typeof fetch;
  youtubeKey: string | null;
  now?: Date;
  /** Only sources never fetched, or not in the last 12 hours. */
  onlyStale?: boolean;
  /** Told about each source as it is done. */
  onOutcome?: (outcome: Outcome) => void;
};

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

async function fetchOne(
  db: Database,
  source: FeedToFetch,
  options: RunOptions,
  now: Date,
): Promise<Outcome> {
  const { id, title } = source;
  let result;
  try {
    result = await fetchSource(source, {
      fetch: options.fetch,
      youtubeKey: options.youtubeKey,
      now,
    });
  } catch (err) {
    if (err instanceof SkipError)
      return { id, title, result: "skipped", added: 0, error: err.message };
    await db.batch([markFailed(source.id, messageOf(err), now)]);
    return { id, title, result: "failed", added: 0, error: messageOf(err) };
  }

  if (result.status === "not_modified") {
    await db.batch([markFetched(source.id, now)]);
    return { id, title, result: "not_modified", added: 0 };
  }

  // A post dated in the future (scheduled, or a wrong clock) counts as published now.
  const nowIso = isoSeconds(now);
  const items = result.feed.items.map((item) =>
    item.publishedAt > nowIso ? { ...item, publishedAt: nowIso } : item,
  );
  const known = await knownGuids(
    db,
    source.id,
    items.map((i) => i.guid),
  );
  const fresh = items.filter((item) => !known.has(item.guid));
  const update = markFetched(source.id, now, {
    feed: result.feed,
    etag: result.etag,
    lastModified: result.lastModified,
  });
  try {
    await db.batch([...insertItems(source.id, fresh, now), update]);
  } catch (err) {
    // Something in the feed the database won't take: count it against this source, not the run.
    await db.batch([
      markFailed(source.id, `couldn't store items: ${messageOf(err)}`, now),
    ]);
    return { id, title, result: "failed", added: 0, error: messageOf(err) };
  }
  return {
    id,
    title,
    result: fresh.length ? "added" : "unchanged",
    added: fresh.length,
  };
}

/** Fetch every followed source that is due. A database that can't be reached fails the run. */
export async function fetchAll(
  db: Database,
  options: RunOptions,
): Promise<Outcome[]> {
  const now = options.now ?? new Date();
  const due = (await followedFeeds(db)).filter(
    (feed) =>
      isDue(feed, now) && (!options.onlyStale || isStale(feed.fetched_at, now)),
  );
  const outcomes: Outcome[] = [];
  let next = 0;
  async function worker() {
    while (next < due.length) {
      const outcome = await fetchOne(db, due[next++], options, now);
      outcomes.push(outcome);
      options.onOutcome?.(outcome);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, due.length) }, worker),
  );
  return outcomes;
}

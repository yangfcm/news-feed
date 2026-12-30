// Fetch one source: a feed, asking only for what changed since last time, or a YouTube channel.

import { parseFeed, type ParsedFeed } from "./parse.ts";
import type { FeedToFetch } from "./store.ts";
import { fetchChannel } from "./youtube.ts";

const TIMEOUT_MS = 30_000;

export type FetchResult =
  | { status: "not_modified" }
  | {
      status: "fetched";
      feed: ParsedFeed;
      etag: string | null;
      lastModified: string | null;
    };

/** A source that can't be fetched in this run, through no fault of its own. */
export class SkipError extends Error {}

export async function fetchSource(
  source: FeedToFetch,
  {
    fetch: fetchFn = fetch,
    youtubeKey,
    now = new Date(),
  }: { fetch?: typeof fetch; youtubeKey: string | null; now?: Date },
): Promise<FetchResult> {
  if (source.type === "YouTube") {
    if (!youtubeKey) throw new SkipError("YOUTUBE_API_KEY is not set");
    const feed = await fetchChannel(
      `https://www.youtube.com/channel/${source.youtube_channel}`,
      { key: youtubeKey, fetch: fetchFn, now },
    );
    return { status: "fetched", feed, etag: null, lastModified: null };
  }

  const response = await fetchFn(source.url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      "User-Agent": "news-feed-fetcher",
      Accept:
        "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
      // A conditional request: a feed that hasn't changed answers 304, with no body to download.
      ...(source.etag ? { "If-None-Match": source.etag } : {}),
      ...(source.last_modified
        ? { "If-Modified-Since": source.last_modified }
        : {}),
    },
  });
  if (response.status === 304) return { status: "not_modified" };
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const feed = parseFeed(await response.text(), {
    baseUrl: response.url || source.url,
    now,
  });
  return {
    status: "fetched",
    feed,
    etag: response.headers.get("ETag"),
    lastModified: response.headers.get("Last-Modified"),
  };
}

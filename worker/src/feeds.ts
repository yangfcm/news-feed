// Turning an address someone pastes into a row of the feeds table: a YouTube channel, a blog's or
// podcast's feed, or a web page that names its feed. The same source is stored once, whoever
// adds it, and later additions reuse the row.
//
// The Worker only reads the start of a feed, enough to know its kind and title. It never parses
// a whole feed: on the free plan a request gets 10 ms of CPU, and a long podcast feed takes more.
// Fetching the items is the fetcher's job, in GitHub Actions.

import { channelRef, resolveChannel, YouTubeError } from "../../shared/youtube-channel.ts";
import { isoSeconds } from "./helper.ts";

/** How much of a response is read: enough for a feed's title and first items, or a page's <head>. */
const READ_BYTES = 128 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

export type FeedType = "Blog" | "Podcast" | "YouTube";

export type FeedRow = {
  id: string;
  type: FeedType;
  url: string;
  slug: string;
  title: string;
  site_url: string | null;
  image_url: string | null;
  youtube_channel: string | null;
  fetched_at: string | null;
  last_error: string | null;
};

export type FeedError = {
  error: "invalid_url" | "fetch_failed" | "not_a_feed" | "youtube_not_configured" | "youtube_failed";
  message: string;
};

export type FeedDeps = {
  fetch?: typeof fetch;
  youtube?: { key?: string; apiBase?: string };
  now?: Date;
};

/** The address as typed, with https:// added when it has no scheme, or null when it can't be one. */
export function normalizeAddress(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** The first `max` bytes of a response's body, as text; the rest is never downloaded. */
export async function readStart(response: Response, max = READ_BYTES): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const bytes = new Uint8Array(Math.min(size, max));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset);
    bytes.set(part, offset);
    offset += part.length;
    if (offset >= bytes.length) break;
  }
  // A cut through a multi-byte character only spoils that one character.
  return new TextDecoder("utf-8").decode(bytes);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** An element's text as people read it: CDATA unwrapped, tags dropped, entities decoded. */
function cleanText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body: string) => {
      if (body[0] !== "#") return ENTITIES[body] ?? match;
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The name of a document's first element, after any XML declaration, comments and doctype. */
function rootElement(text: string): string | null {
  const pattern = /<(\?[\s\S]*?\?>|!--[\s\S]*?-->|![^>]*>)|<([A-Za-z][\w:.-]*)/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[2]) return match[2];
  }
  return null;
}

/** A tag's attributes, by lower-case name. */
function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, name, double, single] of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[name.toLowerCase()] = cleanText(double ?? single ?? "");
  }
  return out;
}

export type Sniffed = { format: "rss" | "atom"; title: string; siteUrl: string | null; isPodcast: boolean };

/** What the start of a document says about it, if it is a feed; null for anything else. */
export function sniffFeed(text: string): Sniffed | null {
  const root = rootElement(text.replace(/^\uFEFF/, ""));
  if (root === "rss" || root === "rdf:RDF") {
    const channel = text.slice(Math.max(0, text.indexOf("<channel")));
    const title = channel.match(/<title\b[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "";
    // The plain <link>, not <atom:link href="…"/>, which points at the feed itself.
    const siteUrl = channel.match(/<link>\s*([^<\s][^<]*?)\s*<\/link>/)?.[1] ?? null;
    const isPodcast =
      /<enclosure\b[^>]*\btype\s*=\s*["']audio\//i.test(text) ||
      /<enclosure\b[^>]*\burl\s*=\s*["'][^"']+\.(mp3|m4a|aac|ogg|opus)\b/i.test(text);
    return { format: "rss", title: cleanText(title), siteUrl: siteUrl ? cleanText(siteUrl) : null, isPodcast };
  }
  if (root === "feed") {
    // The feed's own title and links come before its first entry.
    const head = text.slice(0, text.includes("<entry") ? text.indexOf("<entry") : undefined);
    const title = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "";
    const alternate = [...head.matchAll(/<link\b[^>]*>/g)]
      .map(([tag]) => attributes(tag))
      .find((a) => (a.rel ?? "alternate") === "alternate" && a.href);
    return { format: "atom", title: cleanText(title), siteUrl: alternate?.href ?? null, isPodcast: false };
  }
  return null;
}

/** The feeds a web page names in its <head>, as absolute addresses, in the page's order. */
export function discoverFeedLinks(html: string, base: string): string[] {
  const found: string[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attributes(tag);
    const rel = (a.rel ?? "").toLowerCase().split(/\s+/);
    const type = (a.type ?? "").toLowerCase();
    if (!rel.includes("alternate") || !a.href) continue;
    if (type !== "application/rss+xml" && type !== "application/atom+xml") continue;
    try {
      const url = new URL(a.href, base).toString();
      if (!found.includes(url)) found.push(url);
    } catch {
      // A link that isn't an address: skip it.
    }
  }
  return found;
}

/**
 * A source's name as an address: lower case, with every run of characters that isn't a letter or
 * digit in any script turned into one hyphen, so a Chinese name keeps its characters.
 */
export function slugify(title: string): string {
  const slug = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return Array.from(slug).slice(0, 60).join("").replace(/-+$/, "") || "source";
}

/** A slug no other source has: the name's, or with -2, -3… after it. */
async function freeSlug(db: D1Database, title: string): Promise<string> {
  const base = slugify(title);
  const { results } = await db.prepare("SELECT slug FROM feeds WHERE slug = ?1 OR slug LIKE ?2").bind(base, `${base}-%`).all<{ slug: string }>();
  const taken = new Set(results.map((r) => r.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

const FEED_COLUMNS = "id, type, url, slug, title, site_url, image_url, youtube_channel, fetched_at, last_error";

function feedBy(db: D1Database, column: "url" | "youtube_channel", value: string): Promise<FeedRow | null> {
  return db.prepare(`SELECT ${FEED_COLUMNS} FROM feeds WHERE ${column} = ?1`).bind(value).first<FeedRow>();
}

/**
 * Store a new source, or find the one already stored at the same address. Two people adding the
 * same new source at once both end up with the one row. A slug taken in the meantime is retried.
 */
async function insertFeed(
  db: D1Database,
  feed: { type: FeedType; url: string; title: string; siteUrl: string | null; imageUrl: string | null; youtubeChannel: string | null },
  now: Date,
): Promise<FeedRow> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await feedBy(db, "url", feed.url);
    if (existing) return existing;
    const slug = attempt === 0 ? await freeSlug(db, feed.title) : `${slugify(feed.title)}-${crypto.randomUUID().slice(0, 6)}`;
    try {
      await db
        .prepare(
          `INSERT INTO feeds (id, type, url, slug, title, site_url, image_url, youtube_channel, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        )
        .bind(crypto.randomUUID(), feed.type, feed.url, slug, feed.title, feed.siteUrl, feed.imageUrl, feed.youtubeChannel, isoSeconds(now))
        .run();
    } catch (err) {
      if (!String(err).includes("UNIQUE")) throw err;
      continue;
    }
    const created = await feedBy(db, "url", feed.url);
    if (created) return created;
  }
  throw new Error(`could not store the source at ${feed.url}`);
}

/** An address made absolute against another, or null when there is none or it can't be read. */
function absoluteOrNull(url: string | null, base: string): string | null {
  if (!url) return null;
  try {
    return new URL(url, base).toString();
  } catch {
    return null;
  }
}

const fail = (error: FeedError["error"], message: string): { error: FeedError } => ({ error: { error, message } });

/** A YouTube channel's row, made from the API's details the first time anyone adds it. */
async function youtubeFeed(db: D1Database, address: string, deps: FeedDeps): Promise<{ feed: FeedRow } | { error: FeedError }> {
  const ref = channelRef(address)!;
  // Already stored under its channel id: no need to ask the API.
  if ("id" in ref) {
    const known = await feedBy(db, "youtube_channel", ref.id);
    if (known) return { feed: known };
  }
  const key = deps.youtube?.key;
  if (!key) return fail("youtube_not_configured", "Adding YouTube channels isn't set up on this site.");
  let channel;
  try {
    channel = await resolveChannel(address, { key, apiBase: deps.youtube?.apiBase, fetch: deps.fetch });
  } catch (err) {
    if (err instanceof YouTubeError) return fail("youtube_failed", err.message);
    throw err;
  }
  const known = await feedBy(db, "youtube_channel", channel.id);
  if (known) return { feed: known };
  const feed = await insertFeed(
    db,
    { type: "YouTube", url: channel.url, title: channel.title, siteUrl: channel.url, imageUrl: channel.imageUrl, youtubeChannel: channel.id },
    deps.now ?? new Date(),
  );
  return { feed };
}

const MAX_REDIRECTS = 5;

/**
 * Fetch an address for its start, or say why it couldn't be fetched. Redirects are followed one
 * by one, because the Workers runtime doesn't say where a followed redirect ended up, and the
 * address stored is the one the feed is really at. (Wrangler's local runtime follows redirects
 * even when asked not to, so locally the first address is stored; the fetcher follows it fine.)
 */
export async function fetchStart(address: string, fetchFn: typeof fetch): Promise<{ text: string; url: string } | { error: FeedError }> {
  let url = address;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response;
    try {
      response = await fetchFn(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "User-Agent": "news-feed",
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5",
        },
      });
    } catch (err) {
      return fail("fetch_failed", `Couldn't reach ${url}: ${err instanceof Error ? err.message : err}`);
    }
    const location = response.headers.get("Location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => {});
      const next = absoluteOrNull(location, url);
      if (!next || !/^https?:/.test(next)) return fail("fetch_failed", `${url} redirects somewhere that isn't a web address.`);
      url = next;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return fail("fetch_failed", `${url} answered HTTP ${response.status}.`);
    }
    return { text: await readStart(response), url };
  }
  return fail("fetch_failed", `${address} redirects too many times.`);
}

/** The source at an address someone pasted: found if already stored, else checked and stored. */
export async function findOrCreateFeed(db: D1Database, input: string, deps: FeedDeps = {}): Promise<{ feed: FeedRow } | { error: FeedError }> {
  const fetchFn = deps.fetch ?? fetch;
  const address = normalizeAddress(input);
  if (!address) return fail("invalid_url", "That isn't a web address.");
  if (channelRef(address)) return youtubeFeed(db, address, deps);

  const known = await feedBy(db, "url", address);
  if (known) return { feed: known };

  let fetched = await fetchStart(address, fetchFn);
  if ("error" in fetched) return fetched;
  let sniffed = sniffFeed(fetched.text);

  if (!sniffed) {
    // A web page, perhaps a blog's home page: follow the feed it names, if it names one.
    const [link] = discoverFeedLinks(fetched.text, fetched.url);
    if (!link) return fail("not_a_feed", `${address} isn't a feed, and doesn't name one.`);
    if (channelRef(link)) return youtubeFeed(db, link, deps);
    const linked = await feedBy(db, "url", link);
    if (linked) return { feed: linked };
    fetched = await fetchStart(link, fetchFn);
    if ("error" in fetched) return fetched;
    sniffed = sniffFeed(fetched.text);
    if (!sniffed) return fail("not_a_feed", `${link}, the feed ${address} names, isn't a feed.`);
  }

  // A YouTube channel's own feed, reached through a redirect or a page.
  if (channelRef(fetched.url)) return youtubeFeed(db, fetched.url, deps);

  const feed = await insertFeed(
    db,
    {
      type: sniffed.isPodcast ? "Podcast" : "Blog",
      url: fetched.url,
      title: sniffed.title || new URL(fetched.url).hostname,
      siteUrl: absoluteOrNull(sniffed.siteUrl, fetched.url),
      imageUrl: null,
      youtubeChannel: null,
    },
    deps.now ?? new Date(),
  );
  return { feed };
}

// A whole run against a real SQLite database made from the Worker's migrations, so the tables'
// checks apply as in D1, with a stand-in for the network.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { openSqlite, type Database } from "../src/db.ts";
import { fetchAll } from "../src/fetch-all.ts";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const MIGRATIONS = join(
  import.meta.dirname,
  "..",
  "..",
  "worker",
  "migrations",
);
const NOW = new Date("2026-12-30T00:00:00Z");
const LATER = new Date("2026-12-30T06:00:00Z");
const CHANNEL = "UC" + "c".repeat(22);

let dir: string;
let db: Database & { close(): void };

/** Rows of a query, straight from the database. */
const rows = <T = Record<string, unknown>>(
  sql: string,
  params: (string | number | null)[] = [],
) => db.all<T>(sql, params);

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "fetcher-test-"));
  db = await openSqlite(join(dir, "d1.sqlite"));
  const { DatabaseSync } = await import("node:sqlite");
  const raw = new DatabaseSync(join(dir, "d1.sqlite"));
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort())
    raw.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  const at = "2026-12-01T00:00:00Z";
  raw.exec(`
    INSERT INTO users VALUES ('u1', 'uid-1', 'me@example.com', '${at}');
    INSERT INTO feeds (id, type, url, slug, title, created_at) VALUES
      ('blog', 'Blog', 'https://blog.example/feed.xml', 'blog', 'Blog', '${at}'),
      ('pod', 'Podcast', 'https://pod.example/rss', 'pod', 'Pod', '${at}'),
      ('broken', 'Blog', 'https://broken.example/feed', 'broken', 'Broken', '${at}'),
      ('nobody', 'Blog', 'https://nobody.example/feed', 'nobody', 'Unfollowed', '${at}');
    INSERT INTO feeds (id, type, url, slug, title, youtube_channel, created_at) VALUES
      ('yt', 'YouTube', 'https://www.youtube.com/channel/${CHANNEL}', 'yt', 'Channel', '${CHANNEL}', '${at}');
    INSERT INTO subscriptions (user_id, feed_id, created_at) VALUES
      ('u1', 'blog', '${at}'), ('u1', 'pod', '${at}'), ('u1', 'broken', '${at}'), ('u1', 'yt', '${at}');
  `);
  raw.close();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** The network: each address answers from `pages`; asked keeps what was asked, with its headers. */
function network(pages: Record<string, (headers: Headers) => Response>) {
  const asked: { url: string; headers: Headers }[] = [];
  const fn = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    asked.push({ url, headers });
    const key = Object.keys(pages).find((k) => url.startsWith(k));
    return key
      ? pages[key](headers)
      : new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fn, asked };
}

const youtubeApi = {
  "https://www.googleapis.com/youtube/v3/channels": () =>
    Response.json({
      items: [
        {
          id: CHANNEL,
          snippet: {
            title: "Channel",
            thumbnails: { high: { url: "https://img.example/c.jpg" } },
          },
        },
      ],
    }),
  "https://www.googleapis.com/youtube/v3/playlistItems": () =>
    Response.json({ items: [{ contentDetails: { videoId: "vid1" } }] }),
  "https://www.googleapis.com/youtube/v3/videos": () =>
    Response.json({
      items: [
        {
          id: "vid1",
          snippet: {
            title: "A video",
            publishedAt: "2026-12-29T10:00:00Z",
            liveBroadcastContent: "none",
          },
          contentDetails: { duration: "PT10M" },
        },
      ],
    }),
};

const feeds = {
  "https://blog.example/feed.xml": (h: Headers) =>
    h.get("If-None-Match") === '"v1"'
      ? new Response(null, { status: 304 })
      : new Response(fixture("blog.rss.xml"), { headers: { ETag: '"v1"' } }),
  "https://pod.example/rss": () =>
    new Response(fixture("podcast.rss.xml"), {
      headers: { "Last-Modified": "Tue, 29 Dec 2026 00:00:00 GMT" },
    }),
  "https://broken.example/feed": () => new Response("<html>not a feed</html>"),
};

describe("fetchAll", () => {
  it("stores the items of every followed source, and how each fetch went", async () => {
    const net = network({ ...feeds, ...youtubeApi });
    const outcomes = await fetchAll(db, {
      fetch: net.fn,
      youtubeKey: "key",
      now: NOW,
    });

    const byId = Object.fromEntries(outcomes.map((o) => [o.id, o]));
    assert.deepEqual(Object.keys(byId).sort(), ["blog", "broken", "pod", "yt"]);
    assert.equal(byId.blog.added, 2);
    assert.equal(byId.pod.added, 2);
    assert.equal(byId.yt.added, 1);
    assert.equal(byId.broken.result, "failed");
    assert.ok(
      !net.asked.some((a) => a.url.includes("nobody")),
      "a source nobody follows isn't fetched",
    );

    const [blog] = await rows<{
      etag: string;
      fetched_at: string;
      error_count: number;
    }>("SELECT etag, fetched_at, error_count FROM feeds WHERE id = 'blog'");
    assert.deepEqual(blog, {
      etag: '"v1"',
      fetched_at: "2026-12-30T00:00:00Z",
      error_count: 0,
    });
    const [pod] = await rows<{ last_modified: string; image_url: string }>(
      "SELECT last_modified, image_url FROM feeds WHERE id = 'pod'",
    );
    assert.equal(pod.last_modified, "Tue, 29 Dec 2026 00:00:00 GMT");
    assert.ok(pod.image_url, "the podcast's artwork is kept");
    const [broken] = await rows<{ last_error: string; error_count: number }>(
      "SELECT last_error, error_count FROM feeds WHERE id = 'broken'",
    );
    assert.equal(broken.error_count, 1);
    assert.match(broken.last_error, /not an RSS or Atom feed/);

    const [video] = await rows(
      "SELECT guid, video_id, duration, url FROM items WHERE feed_id = 'yt'",
    );
    assert.deepEqual(video, {
      guid: "vid1",
      video_id: "vid1",
      duration: 600,
      url: "https://www.youtube.com/watch?v=vid1",
    });
    const episodes = await rows<{ audio_url: string }>(
      "SELECT audio_url FROM items WHERE feed_id = 'pod'",
    );
    assert.ok(episodes.every((e) => e.audio_url));
  });

  it("asks only for changes next time, and stores nothing twice", async () => {
    await fetchAll(db, {
      fetch: network({ ...feeds, ...youtubeApi }).fn,
      youtubeKey: "key",
      now: NOW,
    });
    const net = network({ ...feeds, ...youtubeApi });
    const outcomes = await fetchAll(db, {
      fetch: net.fn,
      youtubeKey: "key",
      now: LATER,
    });

    const blogRequest = net.asked.find((a) =>
      a.url.startsWith("https://blog.example"),
    )!;
    assert.equal(blogRequest.headers.get("If-None-Match"), '"v1"');
    const podRequest = net.asked.find((a) =>
      a.url.startsWith("https://pod.example"),
    )!;
    assert.equal(
      podRequest.headers.get("If-Modified-Since"),
      "Tue, 29 Dec 2026 00:00:00 GMT",
    );
    assert.equal(outcomes.find((o) => o.id === "blog")!.result, "not_modified");
    assert.equal(outcomes.find((o) => o.id === "pod")!.result, "unchanged");
    assert.equal(
      (await rows<{ n: number }>("SELECT count(*) AS n FROM items"))[0].n,
      5,
    );
    const [blog] = await rows<{ fetched_at: string }>(
      "SELECT fetched_at FROM feeds WHERE id = 'blog'",
    );
    assert.equal(blog.fetched_at, "2026-12-30T06:00:00Z");
  });

  it("fetches only sources never fetched or 12 hours old, when asked", async () => {
    await db.batch([
      { sql: "UPDATE feeds SET fetched_at = '2026-12-29T12:00:00Z' WHERE id = 'blog'" },
      { sql: "UPDATE feeds SET fetched_at = '2026-12-29T12:00:01Z' WHERE id = 'pod'" },
      // Old enough, but it keeps failing and isn't due yet.
      { sql: "UPDATE feeds SET fetched_at = '2026-12-29T10:00:00Z', error_count = 5 WHERE id = 'broken'" },
      // Old, but still followed by nobody.
      { sql: "UPDATE feeds SET fetched_at = '2026-12-01T00:00:00Z' WHERE id = 'nobody'" },
    ]);
    const outcomes = await fetchAll(db, {
      fetch: network({ ...feeds, ...youtubeApi }).fn,
      youtubeKey: "key",
      now: NOW,
      onlyStale: true,
    });
    assert.deepEqual(outcomes.map((o) => o.id).sort(), ["blog", "yt"]);
  });

  it("skips YouTube without a key, without counting it as a failure", async () => {
    const outcomes = await fetchAll(db, {
      fetch: network(feeds).fn,
      youtubeKey: null,
      now: NOW,
    });
    assert.equal(outcomes.find((o) => o.id === "yt")!.result, "skipped");
    const [yt] = await rows<{ error_count: number; fetched_at: string | null }>(
      "SELECT error_count, fetched_at FROM feeds WHERE id = 'yt'",
    );
    assert.deepEqual(yt, { error_count: 0, fetched_at: null });
  });

  it("tries a source that keeps failing less often, and resets once it works", async () => {
    await db.batch([
      {
        sql: "UPDATE feeds SET error_count = 5, fetched_at = '2026-12-29T23:00:00Z' WHERE id = 'broken'",
      },
    ]);
    const first = await fetchAll(db, {
      fetch: network(feeds).fn,
      youtubeKey: null,
      now: NOW,
    });
    assert.ok(
      !first.some((o) => o.id === "broken"),
      "an hour after its 5th failure, it waits",
    );

    const fixed = network({
      ...feeds,
      "https://broken.example/feed": () => new Response(fixture("rdf.xml")),
    });
    const later = await fetchAll(db, {
      fetch: fixed.fn,
      youtubeKey: null,
      now: new Date("2027-01-02T00:00:00Z"),
    });
    assert.equal(later.find((o) => o.id === "broken")!.result, "added");
    const [broken] = await rows<{
      error_count: number;
      last_error: string | null;
    }>("SELECT error_count, last_error FROM feeds WHERE id = 'broken'");
    assert.deepEqual(broken, { error_count: 0, last_error: null });
  });

  it("dates a post from the future as now", async () => {
    const future = `<rss version="2.0"><channel><title>B</title><item><title>Soon</title><link>https://blog.example/soon</link><pubDate>Fri, 01 Jan 2027 00:00:00 GMT</pubDate></item></channel></rss>`;
    await fetchAll(db, {
      fetch: network({
        ...feeds,
        "https://blog.example/feed.xml": () => new Response(future),
      }).fn,
      youtubeKey: null,
      now: NOW,
    });
    const [item] = await rows<{ published_at: string }>(
      "SELECT published_at FROM items WHERE feed_id = 'blog'",
    );
    assert.equal(item.published_at, "2026-12-30T00:00:00Z");
  });

  it("stores many items in statements D1 accepts", async () => {
    const many = Array.from(
      { length: 50 },
      (_, n) =>
        `<item><title>Post ${n}</title><link>https://blog.example/${n}</link><pubDate>Mon, 28 Dec 2026 0${n % 10}:00:00 GMT</pubDate></item>`,
    ).join("");
    const outcomes = await fetchAll(db, {
      fetch: network({
        ...feeds,
        "https://blog.example/feed.xml": () =>
          new Response(
            `<rss version="2.0"><channel><title>B</title>${many}</channel></rss>`,
          ),
      }).fn,
      youtubeKey: null,
      now: NOW,
    });
    assert.equal(outcomes.find((o) => o.id === "blog")!.added, 50);
  });
});

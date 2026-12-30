// The read routes, through the whole Worker, with items placed around the edges of days.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createTestHarness, unstable_splitSqlQuery } from "wrangler";
import type { Env } from "../src/index.ts";
import { claims, PROJECT, unsigned } from "./helpers.ts";

const ROOT = join(import.meta.dirname, "..");
const SYDNEY = "Australia%2FSydney";

const server = createTestHarness({
  root: ROOT,
  workers: [
    {
      config: {
        name: "news-feed-items-test",
        main: "src/index.ts",
        compatibility_date: "2026-05-03",
        d1_databases: [{ binding: "DB", database_name: "news-feed-test", database_id: "00000000-0000-0000-0000-000000000002" }],
        vars: { FIREBASE_PROJECT_ID: PROJECT, FIREBASE_AUTH_EMULATOR: "true" },
      },
    },
  ],
});

const tokenFor = (sub: string) => unsigned(claims({ sub, email: `${sub}@example.com` }));

async function get(path: string, user: string | null = "alice", method = "GET") {
  const response = await server.fetch(`http://localhost:8787/api/${path}`, {
    method,
    headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

let db: D1Database;
const AT = "2026-12-01T00:00:00Z";

before(async () => {
  await server.listen();
  db = (await server.getWorker<Env>().getEnv()).DB;
  const dir = join(ROOT, "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of unstable_splitSqlQuery(readFileSync(join(dir, file), "utf8"))) await db.prepare(statement).run();
  }
  // The users are made by their first visit, as in real life.
  await get("me", "alice");
  await get("me", "bob");
  const id = async (sub: string) => (await db.prepare("SELECT id FROM users WHERE auth_subject = ?1").bind(sub).first<{ id: string }>())!.id;
  const [alice, bob] = [await id("alice"), await id("bob")];

  const feed = (fid: string, type: string, slug: string, title: string) =>
    db.prepare("INSERT INTO feeds (id, type, url, slug, title, site_url, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)").bind(fid, type, `https://${fid}.example/feed`, slug, title, `https://${fid}.example/`, AT);
  const item = (feedId: string, n: string, publishedAt: string, extra: { audio?: string; duration?: number } = {}) =>
    db
      .prepare("INSERT INTO items (id, feed_id, guid, title, url, published_at, excerpt, audio_url, duration, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
      .bind(`${feedId}-${n}`, feedId, n, `${feedId} ${n}`, `https://${feedId}.example/${n}`, publishedAt, `About ${n}`, extra.audio ?? null, extra.duration ?? null, AT);
  const subscribe = (user: string, feedId: string, title: string | null, categories: string[]) =>
    db.prepare("INSERT INTO subscriptions (user_id, feed_id, title, categories, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(user, feedId, title, JSON.stringify(categories), AT);

  const statements = [
    feed("blog", "Blog", "blog", "A Blog"),
    feed("pod", "Podcast", "中文播客", "中文播客"),
    feed("other", "Blog", "other", "Bob's only"),
    feed("long", "Blog", "long", "Long"),
    // In Sydney: the last second of the 29th, and the first of the 30th.
    item("blog", "edge-29", "2026-12-29T12:59:59Z"),
    item("blog", "edge-30", "2026-12-29T13:00:00Z"),
    item("pod", "ep-30", "2026-12-30T05:00:00Z", { audio: "https://cdn.example/ep.mp3", duration: 1800 }),
    item("blog", "dec-20", "2026-12-20T01:00:00Z"),
    item("blog", "jan-02", "2027-01-02T01:00:00Z"),
    // In Kathmandu (UTC+5:45): 23:59 on the 29th, and midnight on the 30th.
    item("pod", "np-29", "2026-12-29T18:14:00Z"),
    item("pod", "np-30", "2026-12-29T18:15:00Z"),
    item("other", "bob-30", "2026-12-30T02:00:00Z"),
    subscribe(alice, "blog", null, ["Tech"]),
    subscribe(alice, "pod", "My pod", ["News", "中文"]),
    subscribe(alice, "long", null, []),
    subscribe(bob, "other", null, []),
  ];
  // 30 items for paging, five of them in the same second.
  for (let n = 0; n < 30; n += 1) {
    const second = n < 5 ? "2026-11-15T00:00:00Z" : `2026-11-${String(16 + Math.floor(n / 2)).padStart(2, "0")}T0${n % 2}:00:00Z`;
    statements.push(item("long", `p${String(n).padStart(2, "0")}`, second));
  }
  await db.batch(statements);
});

after(() => server.close());

describe("GET /api/calendar", () => {
  it("counts each day where the reader is", async () => {
    const { status, body } = await get(`calendar?from=2026-12-01&to=2027-01-01&tz=${SYDNEY}`);
    assert.equal(status, 200);
    assert.deepEqual(body.days, [
      { date: "2026-12-20", count: 1 },
      { date: "2026-12-29", count: 1 },
      { date: "2026-12-30", count: 4 },
    ]);
    assert.equal(body.latest, "2027-01-02");
  });

  it("counts the same items differently in another zone", async () => {
    const utc = await get("calendar?from=2026-12-29&to=2026-12-31");
    assert.deepEqual(utc.body.days, [
      { date: "2026-12-29", count: 4 },
      { date: "2026-12-30", count: 1 },
    ]);
    // Kathmandu is UTC+5:45: np-29 is at 23:59 on the 29th there, np-30 at midnight on the 30th.
    const nepal = await get("calendar?from=2026-12-29&to=2026-12-31&tz=Asia%2FKathmandu");
    assert.deepEqual(nepal.body.days, [
      { date: "2026-12-29", count: 3 },
      { date: "2026-12-30", count: 2 },
    ]);
  });

  it("refuses a bad zone or range", async () => {
    assert.equal((await get("calendar?from=2026-12-01&to=2027-01-01&tz=Mars%2FBase")).body.error, "invalid_time_zone");
    for (const range of ["from=2026-12-01", "from=2026-12-02&to=2026-12-01", "from=2026-12-01&to=2027-01-13", "from=2026-02-30&to=2026-03-02"]) {
      assert.equal((await get(`calendar?${range}`)).body.error, "invalid_range", range);
    }
  });
});

describe("GET /api/days/:date", () => {
  it("returns the day's items, newest first, with their sources as the user follows them", async () => {
    const { status, body } = await get(`days/2026-12-30?tz=${SYDNEY}`);
    assert.equal(status, 200);
    assert.deepEqual(body.items.map((i: { id: string }) => i.id), ["pod-ep-30", "pod-np-30", "pod-np-29", "blog-edge-30"]);
    const episode = body.items[0];
    assert.deepEqual(episode.source, {
      feedId: "pod",
      slug: "中文播客",
      title: "My pod",
      type: "Podcast",
      siteUrl: "https://pod.example/",
      categories: ["News", "中文"],
    });
    assert.equal(episode.audioUrl, "https://cdn.example/ep.mp3");
    assert.equal(episode.duration, 1800);
    assert.equal(body.previous, "2026-12-29");
    assert.equal(body.next, "2027-01-02");
  });

  it("gives the nearest days with items around an empty day", async () => {
    const { body } = await get(`days/2026-12-25?tz=${SYDNEY}`);
    assert.deepEqual(body, { date: "2026-12-25", items: [], previous: "2026-12-20", next: "2026-12-29" });
  });

  it("has no next day after the newest, and leaves out sources the user doesn't follow", async () => {
    const { body } = await get(`days/2027-01-02?tz=${SYDNEY}`);
    assert.equal(body.next, null);
    const bob = await get(`days/2026-12-30?tz=${SYDNEY}`, "bob");
    assert.deepEqual(bob.body.items.map((i: { id: string }) => i.id), ["other-bob-30"]);
  });

  it("refuses a date that isn't one", async () => {
    assert.equal((await get("days/2026-13-01")).body.error, "invalid_date");
    assert.equal((await get("days/today")).status, 400);
  });
});

describe("GET /api/sources/:slug/items", () => {
  it("pages through a source, newest first, missing nothing and showing nothing twice", async () => {
    const seen: string[] = [];
    let path = "sources/long/items";
    const sizes: number[] = [];
    for (;;) {
      const { status, body } = await get(path);
      assert.equal(status, 200);
      assert.equal(body.source.title, "Long");
      sizes.push(body.items.length);
      seen.push(...body.items.map((i: { id: string }) => i.id));
      if (!body.next) break;
      path = `sources/long/items?before=${encodeURIComponent(body.next)}`;
    }
    assert.deepEqual(sizes, [12, 12, 6]);
    assert.equal(new Set(seen).size, 30);
    assert.deepEqual(seen.slice(-5), ["long-p04", "long-p03", "long-p02", "long-p01", "long-p00"], "same second: by id, descending");
  });

  it("takes a page size, and a Chinese slug", async () => {
    assert.equal((await get("sources/long/items?limit=50")).body.items.length, 30);
    const pod = await get(`sources/${encodeURIComponent("中文播客")}/items?limit=1`);
    assert.equal(pod.status, 200);
    assert.equal(pod.body.source.title, "My pod");
    assert.equal(pod.body.source.sourceTitle, "中文播客");
    assert.equal(pod.body.items.length, 1);
    assert.ok(pod.body.next);
  });

  it("refuses a source the user doesn't follow, and bad paging", async () => {
    assert.equal((await get("sources/other/items")).status, 404);
    assert.equal((await get("sources/nothing/items")).status, 404);
    assert.equal((await get("sources/long/items?before=yesterday")).body.error, "invalid_cursor");
    assert.equal((await get("sources/long/items?limit=0")).body.error, "invalid_limit");
    assert.equal((await get("sources/long/items?limit=51")).body.error, "invalid_limit");
  });
});

describe("the read routes", () => {
  it("need a token, and only take GET", async () => {
    assert.equal((await get("calendar?from=2026-12-01&to=2027-01-01", null)).status, 401);
    assert.equal((await get("days/2026-12-30", null)).status, 401);
    assert.equal((await get("calendar", "alice", "POST")).status, 405);
    assert.equal((await get("sources/long")).status, 404);
    assert.equal((await get("sources/long/items/more")).status, 404);
  });

  it("count each subscription's items", async () => {
    const { body } = await get("subscriptions");
    const long = body.subscriptions.find((s: { slug: string }) => s.slug === "long");
    assert.equal(long.itemCount, 30);
    assert.equal(long.latestItemAt, "2026-11-30T01:00:00Z");
  });
});

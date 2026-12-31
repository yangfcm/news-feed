// The subscription routes, through the whole Worker. A small local web server stands in for the
// sources people add, and for the YouTube API, so the tests need no network and no real key.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { createTestHarness, unstable_splitSqlQuery } from "wrangler";
import type { Env } from "../src/index.ts";
import { claims, PROJECT, unsigned } from "./helpers.ts";

const ROOT = join(import.meta.dirname, "..");
const CHANNEL_ID = "UC" + "b".repeat(22);

const rss = (title: string, item = "<item><title>Post</title><link>https://blog.example/1</link></item>") =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><link>https://blog.example/</link>${item}</channel></rss>`;

// What the stand-in server answers, by path. youtubeCalls counts calls to the fake API.
let youtubeCalls = 0;
// Requests to start the fetch workflow, and what the fake GitHub answers.
let dispatches: { auth?: string; body: unknown }[] = [];
let githubStatus = 204;
const pages: Record<string, () => { status?: number; type?: string; body: string; location?: string }> = {
  "/blog.xml": () => ({ type: "application/rss+xml", body: rss("Example Blog") }),
  "/same-name.xml": () => ({ type: "application/rss+xml", body: rss("Example Blog") }),
  "/pod.xml": () => ({
    type: "application/rss+xml",
    body: rss("Example Pod", `<item><title>Ep 1</title><enclosure url="https://cdn.example/1.mp3" type="audio/mpeg" length="1"/></item>`),
  }),
  "/atom.xml": () => ({
    type: "application/atom+xml",
    body: `<feed xmlns="http://www.w3.org/2005/Atom"><title>中文博客</title><link href="/"/><entry><title>E</title></entry></feed>`,
  }),
  "/home": () => ({
    type: "text/html",
    body: `<!DOCTYPE html><html><head><title>Home</title><link rel="alternate" type="application/rss+xml" href="/blog.xml"></head></html>`,
  }),
  "/plain-page": () => ({ type: "text/html", body: "<!DOCTYPE html><html><head><title>No feed</title></head></html>" }),
  "/moved": () => ({ status: 301, location: "/pod.xml", body: "" }),
  "/missing": () => ({ status: 404, body: "not here" }),
  "/yt/channels": () => {
    youtubeCalls += 1;
    return {
      type: "application/json",
      body: JSON.stringify({
        items: [{ id: CHANNEL_ID, snippet: { title: "Example Channel", thumbnails: { high: { url: "https://img.example/c.jpg" } } } }],
      }),
    };
  },
};

const DISPATCH_PATH = "/gh/repos/owner/repo/actions/workflows/fetch.yml/dispatches";

const stand_in = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === DISPATCH_PATH) {
    let body = "";
    for await (const chunk of req) body += chunk;
    dispatches.push({ auth: req.headers.authorization, body: JSON.parse(body) });
    return res.writeHead(githubStatus).end();
  }
  const page = pages[new URL(req.url ?? "/", "http://x").pathname];
  if (!page) return res.writeHead(404).end();
  const { status = 200, type = "text/plain", body, location } = page();
  res.writeHead(status, { "Content-Type": type, ...(location ? { Location: location } : {}) }).end(body);
});
await new Promise<void>((resolve) => stand_in.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${(stand_in.address() as AddressInfo).port}`;

const server = createTestHarness({
  root: ROOT,
  workers: [
    {
      config: {
        name: "news-feed-subscriptions-test",
        main: "src/index.ts",
        compatibility_date: "2026-05-03",
        d1_databases: [{ binding: "DB", database_name: "news-feed-test", database_id: "00000000-0000-0000-0000-000000000001" }],
        vars: {
          FIREBASE_PROJECT_ID: PROJECT,
          FIREBASE_AUTH_EMULATOR: "true",
          YOUTUBE_API_KEY: "test-key",
          YOUTUBE_API_BASE: `${BASE}/yt`,
          GITHUB_DISPATCH_TOKEN: "test-token",
          GITHUB_REPOSITORY: "owner/repo",
          GITHUB_API_BASE: `${BASE}/gh`,
        },
      },
    },
  ],
});

let db: D1Database;

before(async () => {
  await server.listen();
  db = (await server.getWorker<Env>().getEnv()).DB;
  const dir = join(ROOT, "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of unstable_splitSqlQuery(readFileSync(join(dir, file), "utf8"))) await db.prepare(statement).run();
  }
});

after(async () => {
  await server.close();
  stand_in.close();
});

beforeEach(async () => {
  await db.prepare("DELETE FROM feeds").run();
  await db.prepare("DELETE FROM users").run();
  youtubeCalls = 0;
  dispatches = [];
  githubStatus = 204;
});

const tokenFor = (sub: string) => unsigned(claims({ sub, email: `${sub}@example.com` }));

async function call(method: string, path: string, { user = "alice", body }: { user?: string | null; body?: unknown } = {}) {
  const response = await server.fetch(`http://localhost:8787/api/subscriptions${path}`, {
    method,
    headers: {
      ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const add = (url: string, extra: object = {}, user = "alice") => call("POST", "", { user, body: { url, ...extra } });
const count = async (table: "feeds" | "subscriptions") =>
  (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

describe("POST /api/subscriptions", () => {
  it("follows a blog's feed, with categories", async () => {
    const { status, body } = await add(`${BASE}/blog.xml`, { categories: ["Tech", " tech ", "News"] });
    assert.equal(status, 201);
    const s = body.subscription;
    assert.equal(s.type, "Blog");
    assert.equal(s.title, "Example Blog");
    assert.equal(s.slug, "example-blog");
    assert.equal(s.url, `${BASE}/blog.xml`);
    assert.equal(s.siteUrl, "https://blog.example/");
    assert.deepEqual(s.categories, ["Tech", "News"]);
    assert.equal(s.fetchedAt, null);
  });

  it("answers 200 and changes nothing when already following", async () => {
    await add(`${BASE}/blog.xml`, { categories: ["Tech"] });
    const { status, body } = await add(`${BASE}/blog.xml`, { categories: ["Other"] });
    assert.equal(status, 200);
    assert.deepEqual(body.subscription.categories, ["Tech"]);
    assert.equal(await count("subscriptions"), 1);
  });

  it("stores a source once, whoever adds it", async () => {
    const first = await add(`${BASE}/blog.xml`, {}, "alice");
    const second = await add(`${BASE}/blog.xml`, {}, "bob");
    assert.equal(second.status, 201);
    assert.equal(second.body.subscription.feedId, first.body.subscription.feedId);
    assert.equal(await count("feeds"), 1);
  });

  it("knows a podcast by its audio, and Atom with a Chinese name", async () => {
    assert.equal((await add(`${BASE}/pod.xml`)).body.subscription.type, "Podcast");
    const atom = (await add(`${BASE}/atom.xml`)).body.subscription;
    assert.equal(atom.type, "Blog");
    assert.equal(atom.slug, "中文博客");
    assert.equal(atom.siteUrl, `${BASE}/`);
  });

  it("follows the feed a web page names", async () => {
    const page = await add(`${BASE}/home`);
    assert.equal(page.status, 201);
    assert.equal(page.body.subscription.url, `${BASE}/blog.xml`);
    // The feed's own address is the same source.
    const direct = await add(`${BASE}/blog.xml`, {}, "bob");
    assert.equal(direct.body.subscription.feedId, page.body.subscription.feedId);
  });

  it("follows a redirect", async () => {
    // Which address is stored is tested in feeds.test.ts: wrangler's local runtime follows
    // redirects itself and doesn't say where they led, unlike Cloudflare's.
    const { status, body } = await add(`${BASE}/moved`);
    assert.equal(status, 201);
    assert.equal(body.subscription.type, "Podcast");
  });

  it("gives two sources with the same name different slugs", async () => {
    await add(`${BASE}/blog.xml`);
    assert.equal((await add(`${BASE}/same-name.xml`)).body.subscription.slug, "example-blog-2");
  });

  it("follows a YouTube channel, asking the API once", async () => {
    const { status, body } = await add("https://www.youtube.com/@example");
    assert.equal(status, 201);
    assert.equal(body.subscription.type, "YouTube");
    assert.equal(body.subscription.title, "Example Channel");
    assert.equal(body.subscription.url, `https://www.youtube.com/channel/${CHANNEL_ID}`);
    assert.equal(body.subscription.imageUrl, "https://img.example/c.jpg");
    // By its id, the channel is known already: no call to the API.
    const again = await add(`https://www.youtube.com/channel/${CHANNEL_ID}`, {}, "bob");
    assert.equal(again.body.subscription.feedId, body.subscription.feedId);
    assert.equal(youtubeCalls, 1);
  });

  it("refuses what isn't a feed, and stores nothing", async () => {
    const cases: [string, number, string][] = [
      [`${BASE}/plain-page`, 422, "not_a_feed"],
      [`${BASE}/missing`, 502, "fetch_failed"],
      ["not an address", 400, "invalid_url"],
    ];
    for (const [url, status, code] of cases) {
      const response = await add(url);
      assert.equal(response.status, status, url);
      assert.equal(response.body.error, code, url);
      assert.ok(response.body.message, url);
    }
    assert.equal(await count("feeds"), 0);
  });

  it("refuses a body without a url, or with bad categories", async () => {
    assert.equal((await call("POST", "", { body: { address: "x" } })).body.error, "invalid_body");
    assert.equal((await call("POST", "", { body: "not json" })).body.error, "invalid_body");
    assert.equal((await add(`${BASE}/blog.xml`, { categories: "Tech" })).body.error, "invalid_categories");
    assert.equal(await count("feeds"), 0);
  });
});

describe("following a source starts a fetch", () => {
  // The Worker asks GitHub after it has answered.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  it("when the source is new", async () => {
    await add(`${BASE}/blog.xml`);
    await settle();
    assert.deepEqual(dispatches, [{ auth: "Bearer test-token", body: { ref: "main", inputs: { only_stale: "true" } } }]);
  });

  const fetchedHoursAgo = (hours: number) =>
    db
      .prepare("UPDATE feeds SET fetched_at = ?1")
      .bind(new Date(Date.now() - hours * 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z"))
      .run();

  it("when it was last fetched over 12 hours ago, such as after everyone stopped following it", async () => {
    const { feedId } = (await add(`${BASE}/blog.xml`)).body.subscription;
    await call("DELETE", `/${feedId}`);
    await settle();
    dispatches = [];
    await fetchedHoursAgo(13);
    assert.equal((await add(`${BASE}/blog.xml`, {}, "bob")).body.subscription.feedId, feedId);
    await settle();
    assert.equal(dispatches.length, 1);
  });

  it("but not when it was fetched in the last 12 hours", async () => {
    await add(`${BASE}/blog.xml`);
    await settle();
    dispatches = [];
    await fetchedHoursAgo(11);
    assert.equal((await add(`${BASE}/blog.xml`, {}, "bob")).status, 201);
    await settle();
    assert.deepEqual(dispatches, []);
  });

  it("nor when the user follows it already, or it can't be added", async () => {
    await add(`${BASE}/blog.xml`);
    await settle();
    dispatches = [];
    assert.equal((await add(`${BASE}/blog.xml`)).status, 200);
    assert.equal((await add(`${BASE}/missing`)).status, 502);
    await settle();
    assert.deepEqual(dispatches, []);
  });

  it("and still follows it when GitHub refuses", async () => {
    githubStatus = 403;
    assert.equal((await add(`${BASE}/blog.xml`)).status, 201);
    await settle();
    assert.equal(dispatches.length, 1);
    assert.equal(await count("subscriptions"), 1);
  });
});

describe("GET /api/subscriptions", () => {
  it("lists only the user's own, by name", async () => {
    await add(`${BASE}/pod.xml`, {}, "alice");
    await add(`${BASE}/blog.xml`, {}, "alice");
    await add(`${BASE}/atom.xml`, {}, "bob");
    const { status, body } = await call("GET", "");
    assert.equal(status, 200);
    assert.deepEqual(body.subscriptions.map((s: { title: string }) => s.title), ["Example Blog", "Example Pod"]);
  });
});

describe("PATCH /api/subscriptions/:feedId", () => {
  it("renames and recategorises, and null brings back the source's name", async () => {
    const { feedId } = (await add(`${BASE}/blog.xml`)).body.subscription;
    const renamed = await call("PATCH", `/${feedId}`, { body: { title: " My  blog ", categories: ["Reading"] } });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.subscription.title, "My blog");
    assert.equal(renamed.body.subscription.sourceTitle, "Example Blog");
    assert.deepEqual(renamed.body.subscription.categories, ["Reading"]);

    const reset = await call("PATCH", `/${feedId}`, { body: { title: null } });
    assert.equal(reset.body.subscription.title, "Example Blog");
    assert.deepEqual(reset.body.subscription.categories, ["Reading"]);
  });

  it("refuses bad values, and another user's subscription", async () => {
    const { feedId } = (await add(`${BASE}/blog.xml`)).body.subscription;
    assert.equal((await call("PATCH", `/${feedId}`, { body: {} })).status, 400);
    assert.equal((await call("PATCH", `/${feedId}`, { body: { categories: [""] } })).status, 400);
    assert.equal((await call("PATCH", `/${feedId}`, { body: { title: 5 } })).status, 400);
    assert.equal((await call("PATCH", `/${feedId}`, { user: "bob", body: { title: "Mine" } })).status, 404);
  });
});

describe("DELETE /api/subscriptions/:feedId", () => {
  it("stops following, and keeps the source for others", async () => {
    const { feedId } = (await add(`${BASE}/blog.xml`)).body.subscription;
    await add(`${BASE}/blog.xml`, {}, "bob");
    assert.equal((await call("DELETE", `/${feedId}`)).status, 204);
    assert.equal((await call("DELETE", `/${feedId}`)).status, 404);
    assert.deepEqual((await call("GET", "")).body.subscriptions, []);
    assert.equal((await call("GET", "", { user: "bob" })).body.subscriptions.length, 1);
    assert.equal(await count("feeds"), 1);
  });
});

describe("the subscription routes refuse", () => {
  it("a request without a token", async () => {
    assert.equal((await call("GET", "", { user: null })).status, 401);
    assert.equal((await call("POST", "", { user: null, body: { url: `${BASE}/blog.xml` } })).status, 401);
    assert.equal(await count("feeds"), 0);
  });
  it("methods they don't have", async () => {
    assert.equal((await call("PUT", "")).status, 405);
    assert.equal((await call("POST", "/some-id")).status, 405);
    assert.equal((await call("GET", "/some-id/more")).status, 404);
  });
});

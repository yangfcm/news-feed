// The Worker as a whole, run by wrangler's test harness with a local D1 that has the
// migrations applied. Tokens are the emulator's unsigned kind, which the Worker accepts here
// because FIREBASE_AUTH_EMULATOR is on and the requests are for localhost.

import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { createTestHarness, unstable_splitSqlQuery } from "wrangler";
import type { Env } from "../src/index.ts";
import { claims, PROJECT, unsigned } from "./helpers.ts";

const ORIGIN = "http://localhost:3000";
const ROOT = join(import.meta.dirname, "..");

// A stand-in for web/out: one page and the 404 page, so the tests don't need a website build.
const ASSETS = mkdtempSync(join(tmpdir(), "news-feed-assets-"));
mkdirSync(join(ASSETS, "signin"));
writeFileSync(join(ASSETS, "signin", "index.html"), "<p>sign in page</p>");
writeFileSync(join(ASSETS, "404.html"), "<p>site 404 page</p>");

const server = createTestHarness({
  root: ROOT,
  workers: [
    {
      config: {
        name: "news-feed-test",
        main: "src/index.ts",
        compatibility_date: "2026-05-03",
        // As in wrangler.jsonc, with the stand-in files.
        assets: {
          directory: ASSETS,
          binding: "ASSETS",
          html_handling: "auto-trailing-slash",
          not_found_handling: "404-page",
          run_worker_first: ["/api/*"],
        },
        d1_databases: [
          {
            binding: "DB",
            database_name: "news-feed-test",
            database_id: "00000000-0000-0000-0000-000000000000",
          },
        ],
        vars: {
          FIREBASE_PROJECT_ID: PROJECT,
          FIREBASE_AUTH_EMULATOR: "true",
          DEV_ALLOWED_ORIGIN: ORIGIN,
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
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    for (const statement of unstable_splitSqlQuery(
      readFileSync(join(dir, file), "utf8"),
    ))
      await db.prepare(statement).run();
  }
});

// after(() => server.close());
after(async () => {
  await server.close();
  rmSync(ASSETS, { recursive: true, force: true });
});

beforeEach(async () => {
  await db.prepare("DELETE FROM users").run();
});

async function call({
  token,
  url = "http://localhost:8787/api/me",
  method = "GET",
  headers = {},
}: {
  token?: string;
  url?: string;
  method?: string;
  headers?: Record<string, string>;
} = {}) {
  const response = await server.fetch(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : null,
  };
}

const tokenFor = (sub: string, email = `${sub}@example.com`, extra = {}) =>
  unsigned(claims({ sub, email, ...extra }));
const userCount = async () =>
  (await db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>())
    ?.n;

describe("GET /api/health", () => {
  it("reports the Worker up, and nothing about the users", async () => {
    await call({ token: tokenFor("u1") });
    const { status, body } = await call({
      url: "http://localhost:8787/api/health",
    });
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true });
  });
});

describe("routing", () => {
  it("serves a page from the website's files", async () => {
    const response = await server.fetch("http://localhost:8787/signin/");
    assert.equal(response.status, 200);
    assert.match(await response.text(), /sign in page/);
  });
  it("answers a page that doesn't exist with the site's 404 page", async () => {
    const response = await server.fetch("http://localhost:8787/no-such-page/");
    assert.equal(response.status, 404);
    assert.match(await response.text(), /site 404 page/);
  });
  it("answers an unknown API path with JSON", async () => {
    const { status, body } = await call({
      url: "http://localhost:8787/api/nothing",
    });
    assert.equal(status, 404);
    assert.equal(body.error, "not_found");
  });
});

describe("GET /api/me refuses", () => {
  it("a request without a token", async () => {
    const { status, body } = await call();
    assert.equal(status, 401);
    assert.equal(body.error, "unauthenticated");
  });
  it("a token that isn't one", async () => {
    assert.equal(
      (await call({ token: "nonsense" })).body.error,
      "invalid_token",
    );
  });
  it("an unverified email, and makes no user", async () => {
    const { status, body } = await call({
      token: tokenFor("u1", undefined, { email_verified: false }),
    });
    assert.equal(status, 403);
    assert.equal(body.error, "email_not_verified");
    assert.equal(await userCount(), 0);
  });
  it("the emulator's unsigned tokens when the request isn't for localhost", async () => {
    const { status } = await call({
      token: tokenFor("u1"),
      url: "https://news.example.com/api/me",
    });
    assert.equal(status, 401);
  });
  it("other methods and paths", async () => {
    assert.equal(
      (await call({ token: tokenFor("u1"), method: "POST" })).status,
      405,
    );
    assert.equal(
      (await call({ url: "http://localhost:8787/api/other" })).status,
      404,
    );
  });
  it("to be cached", async () => {
    assert.equal((await call()).headers.get("Cache-Control"), "no-store");
  });
});

describe("GET /api/me with a valid token", () => {
  it("makes the user on the first visit", async () => {
    const { status, body } = await call({ token: tokenFor("u1") });
    assert.equal(status, 200);
    assert.equal(body.user.email, "u1@example.com");
    assert.match(body.user.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.equal(await userCount(), 1);
  });
  it("returns the same user on later visits", async () => {
    const first = await call({ token: tokenFor("u1") });
    const second = await call({ token: tokenFor("u1") });
    assert.equal(second.body.user.id, first.body.user.id);
    assert.equal(await userCount(), 1);
  });
  it("refreshes the email from the token", async () => {
    await call({ token: tokenFor("u1", "old@example.com") });
    assert.equal(
      (await call({ token: tokenFor("u1", "new@example.com") })).body.user
        .email,
      "new@example.com",
    );
  });
  it("keeps the old email when the new one belongs to another user", async () => {
    await call({ token: tokenFor("u1", "taken@example.com") });
    await call({ token: tokenFor("u2", "mine@example.com") });
    const { status, body } = await call({
      token: tokenFor("u2", "taken@example.com"),
    });
    assert.equal(status, 200);
    assert.equal(body.user.email, "mine@example.com");
  });
  it("refuses a new Firebase account whose email an existing user has", async () => {
    await call({ token: tokenFor("u1", "same@example.com") });
    const { status, body } = await call({
      token: tokenFor("u2", "same@example.com"),
    });
    assert.equal(status, 409);
    assert.equal(body.error, "email_in_use");
  });
});

describe("CORS for the development origin", () => {
  it("answers a preflight from that origin", async () => {
    const { status, headers } = await call({
      method: "OPTIONS",
      headers: { Origin: ORIGIN },
    });
    assert.equal(status, 204);
    assert.equal(headers.get("Access-Control-Allow-Origin"), ORIGIN);
  });
  it("gives no CORS headers to any other origin", async () => {
    const { headers } = await call({
      token: tokenFor("u1"),
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(headers.get("Access-Control-Allow-Origin"), null);
  });
});

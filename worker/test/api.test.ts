// The Worker as a whole, run by wrangler's test harness with a local D1 that has the
// migrations applied. Tokens are the emulator's unsigned kind, which the Worker accepts here
// because FIREBASE_AUTH_EMULATOR is on and the requests are for localhost.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { createTestHarness, unstable_splitSqlQuery } from "wrangler";
import type { Env } from "../src/index.ts";
import { claims, PROJECT, unsigned } from "./helpers.ts";

const ORIGIN = "http://localhost:3000";
const ROOT = join(import.meta.dirname, "..");

const server = createTestHarness({
  root: ROOT,
  workers: [
    {
      config: {
        name: "news-feed-test",
        main: "src/index.ts",
        compatibility_date: "2026-05-03",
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

after(() => server.close());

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
  it("reports the Worker up, with the number of users", async () => {
    const health = () => call({ url: "http://localhost:8787/api/health" });
    const { status, body } = await health();
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true, users: 0 });
    await call({ token: tokenFor("u1") });
    assert.equal((await health()).body.users, 1);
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

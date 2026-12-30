import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { d1Http, MAX_PARAMS } from "../src/db.ts";
import { insertItems, isDue } from "../src/store.ts";
import type { ParsedItem } from "../src/parse.ts";

const NOW = new Date("2026-12-30T12:00:00Z");
const hoursAgo = (h: number) =>
  new Date(NOW.getTime() - h * 3600_000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");

describe("isDue", () => {
  it("is always due when it has never failed much, or never been fetched", () => {
    assert.equal(
      isDue({ error_count: 0, fetched_at: hoursAgo(0.1) }, NOW),
      true,
    );
    assert.equal(
      isDue({ error_count: 2, fetched_at: hoursAgo(0.1) }, NOW),
      true,
    );
    assert.equal(isDue({ error_count: 9, fetched_at: null }, NOW), true);
  });
  it("waits longer after each failure from the third, at most a week", () => {
    assert.equal(
      isDue({ error_count: 3, fetched_at: hoursAgo(6) }, NOW),
      false,
    );
    assert.equal(
      isDue({ error_count: 3, fetched_at: hoursAgo(12) }, NOW),
      true,
    );
    assert.equal(
      isDue({ error_count: 4, fetched_at: hoursAgo(18) }, NOW),
      false,
    );
    assert.equal(
      isDue({ error_count: 4, fetched_at: hoursAgo(24) }, NOW),
      true,
    );
    assert.equal(
      isDue({ error_count: 20, fetched_at: hoursAgo(24 * 6) }, NOW),
      false,
    );
    assert.equal(
      isDue({ error_count: 20, fetched_at: hoursAgo(24 * 7) }, NOW),
      true,
    );
  });
});

describe("insertItems", () => {
  it("keeps each statement within D1's parameter limit", () => {
    const item: ParsedItem = {
      guid: "g",
      title: "t",
      url: "u",
      publishedAt: "2026-12-30T00:00:00Z",
      excerpt: null,
      imageUrl: null,
      audioUrl: null,
      videoId: null,
      duration: null,
    };
    const statements = insertItems(
      "f",
      Array.from({ length: 50 }, (_, n) => ({ ...item, guid: `g${n}` })),
      NOW,
    );
    assert.equal(statements.length, 7);
    for (const s of statements) assert.ok(s.params!.length <= MAX_PARAMS);
    assert.equal(
      statements
        .flatMap((s) => s.params!)
        .filter((p) => typeof p === "string" && p.startsWith("g")).length,
      50,
    );
  });
});

describe("d1Http", () => {
  const options = {
    accountId: "acc",
    databaseId: "db",
    token: "secret-token",
    retryDelayMs: 1,
  };

  it("sends a query and returns its rows", async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return Response.json({
        success: true,
        result: [{ results: [{ n: 1 }], success: true }],
      });
    }) as unknown as typeof fetch;
    const rows = await d1Http({ ...options, fetch: fetchFn }).all(
      "SELECT ? AS n",
      [1],
    );
    assert.deepEqual(rows, [{ n: 1 }]);
    assert.equal(
      sent!.url,
      "https://api.cloudflare.com/client/v4/accounts/acc/d1/database/db/query",
    );
    assert.equal(
      new Headers(sent!.init.headers).get("Authorization"),
      "Bearer secret-token",
    );
    assert.deepEqual(JSON.parse(String(sent!.init.body)), {
      sql: "SELECT ? AS n",
      params: [1],
    });
  });

  it("sends a batch as one request", async () => {
    let body: unknown;
    const fetchFn = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return Response.json({ success: true, result: [] });
    }) as unknown as typeof fetch;
    await d1Http({ ...options, fetch: fetchFn }).batch([
      { sql: "A", params: ["x"] },
      { sql: "B" },
    ]);
    assert.deepEqual(body, {
      batch: [
        { sql: "A", params: ["x"] },
        { sql: "B", params: [] },
      ],
    });
  });

  it("tries again after a rate limit, and reports an error without the token", async () => {
    let calls = 0;
    const flaky = (async () => {
      calls += 1;
      return calls === 1
        ? new Response("slow down", { status: 429 })
        : Response.json({ success: true, result: [{ results: [] }] });
    }) as unknown as typeof fetch;
    await d1Http({ ...options, fetch: flaky }).all("SELECT 1");
    assert.equal(calls, 2);

    const refused = (async () =>
      Response.json(
        {
          success: false,
          errors: [{ code: 10000, message: "Authentication error" }],
        },
        { status: 403 },
      )) as unknown as typeof fetch;
    await assert.rejects(
      d1Http({ ...options, fetch: refused }).all("SELECT 1"),
      (err: Error) => {
        assert.equal(err.message, "D1: Authentication error");
        assert.doesNotMatch(err.message, /secret-token/);
        return true;
      },
    );
  });
});

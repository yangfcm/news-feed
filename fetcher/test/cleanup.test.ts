// The cleanup against a real SQLite database made from the Worker's migrations.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { cleanup, KEEP_NEWEST } from "../src/cleanup.ts";
import { openSqlite, type Database } from "../src/db.ts";
import { MAX_ITEMS } from "../src/parse.ts";

const MIGRATIONS = join(import.meta.dirname, "..", "..", "worker", "migrations");
const NOW = new Date("2026-12-31T00:00:00Z");
const AT = "2020-01-01T00:00:00Z";

let dir: string;
let db: Database & { close(): void };

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "cleanup-test-"));
  const path = join(dir, "d1.sqlite");
  const raw = new DatabaseSync(path);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort())
    raw.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  raw.exec(`INSERT INTO feeds (id, type, url, slug, title, created_at) VALUES
    ('a', 'Blog', 'https://a.example/', 'a', 'A', '${AT}'),
    ('b', 'Blog', 'https://b.example/', 'b', 'B', '${AT}')`);
  raw.close();
  db = await openSqlite(path);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** `count` items of a source, one a minute going back from `newest`; -0 is the newest. */
const add = (feed: string, prefix: string, count: number, newest: string) =>
  db.batch(
    Array.from({ length: count }, (_, n) => ({
      sql: "INSERT INTO items (id, feed_id, guid, title, url, published_at, created_at) VALUES (?, ?, ?, 'T', 'https://x.example/', ?, ?)",
      params: [
        `${feed}-${prefix}-${n}`,
        feed,
        `${prefix}-${n}`,
        new Date(Date.parse(newest) - n * 60_000).toISOString().replace(".000Z", "Z"),
        AT,
      ],
    })),
  );

const ids = async (feed: string) =>
  (await db.all<{ id: string }>("SELECT id FROM items WHERE feed_id = ?", [feed])).map((r) => r.id);

describe("cleanup", () => {
  it("keeps everything from the last year, even over 100", async () => {
    await add("a", "recent", 150, "2026-12-01T00:00:00Z");
    assert.deepEqual(await cleanup(db, { now: NOW }), []);
    assert.equal((await ids("a")).length, 150);
  });

  it("deletes older items beyond the newest 100, source by source", async () => {
    await add("a", "recent", 30, "2026-12-01T00:00:00Z");
    await add("a", "old", 90, "2025-06-01T00:00:00Z");
    await add("b", "old", 100, "2022-06-01T00:00:00Z");
    assert.deepEqual(await cleanup(db, { now: NOW }), [{ title: "A", items: 20 }]);
    const left = await ids("a");
    assert.equal(left.length, 100);
    assert.ok(left.includes("a-old-69") && !left.includes("a-old-70"), "the oldest go");
    assert.equal((await ids("b")).length, 100);
    assert.deepEqual(await cleanup(db, { now: NOW }), [], "nothing left to delete");
  });

  it("deletes every older item when the last year has over 100", async () => {
    await add("a", "recent", 120, "2026-12-01T00:00:00Z");
    await add("a", "old", 40, "2025-06-01T00:00:00Z");
    await cleanup(db, { now: NOW });
    assert.equal((await ids("a")).length, 120);
  });

  it("keeps an item exactly a year old", async () => {
    await add("a", "recent", 100, "2026-12-01T00:00:00Z");
    await add("a", "edge", 2, "2025-12-31T00:00:00Z");
    await cleanup(db, { now: NOW });
    const left = await ids("a");
    assert.ok(left.includes("a-edge-0") && !left.includes("a-edge-1"));
  });

  it("only counts on a dry run", async () => {
    await add("a", "old", 130, "2024-06-01T00:00:00Z");
    assert.deepEqual(await cleanup(db, { now: NOW, dryRun: true }), [{ title: "A", items: 30 }]);
    assert.equal((await ids("a")).length, 130);
  });

  it("keeps at least as many as a fetch brings, so none come back", () => {
    assert.ok(KEEP_NEWEST >= MAX_ITEMS);
  });
});

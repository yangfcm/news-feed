// The database the fetcher writes to: the real D1, through Cloudflare's HTTP API, or the local D1
// that `npm run dev:api` uses, which is a SQLite file under .wrangler/. Both look the same here.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export type Param = string | number | null;
export type Statement = { sql: string; params?: Param[] };

export interface Database {
  /** The rows of one query. */
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
  /** Several statements as one transaction: all of them happen, or none. */
  batch(statements: Statement[]): Promise<void>;
}

/** The most parameters D1 takes in one statement. */
export const MAX_PARAMS = 100;

type D1Response = {
  success: boolean;
  errors?: { code?: number; message?: string }[];
  result?: { results?: unknown[]; success?: boolean }[];
};

/**
 * The real D1, through Cloudflare's HTTP API. The token needs D1 Write permission. Requests that
 * fail for the moment (rate limits, server errors) are tried again, up to three times.
 */
export function d1Http({
  accountId,
  databaseId,
  token,
  fetch: fetchFn = fetch,
  retryDelayMs = 2000,
}: {
  accountId: string;
  databaseId: string;
  token: string;
  fetch?: typeof fetch;
  retryDelayMs?: number;
}): Database {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;

  async function post(body: unknown): Promise<D1Response["result"]> {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetchFn(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const json = (await response
        .json()
        .catch(() => null)) as D1Response | null;
      if (response.ok && json?.success) return json.result ?? [];
      const retry = response.status === 429 || response.status >= 500;
      if (retry && attempt < 3) {
        await new Promise((resolve) =>
          setTimeout(resolve, retryDelayMs * attempt),
        );
        continue;
      }
      const message =
        json?.errors?.map((e) => e.message).join("; ") ||
        `HTTP ${response.status}`;
      // The message is Cloudflare's; the token is never part of it.
      throw new Error(`D1: ${message}`);
    }
  }

  return {
    async all<T>(sql: string, params: Param[] = []) {
      const result = await post({ sql, params });
      return (result?.[0]?.results ?? []) as T[];
    },
    async batch(statements) {
      if (statements.length)
        await post({
          batch: statements.map(({ sql, params = [] }) => ({ sql, params })),
        });
    },
  };
}

/** A SQLite file, such as the local D1. node:sqlite is loaded only when this is used. */
export async function openSqlite(
  path: string,
): Promise<Database & { close(): void }> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  return {
    async all<T>(sql: string, params: Param[] = []) {
      // Plain objects, as D1 gives: node:sqlite's rows have no prototype.
      return db
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...row })) as T[];
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        for (const { sql, params = [] } of statements)
          db.prepare(sql).run(...params);
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    close: () => db.close(),
  };
}

/**
 * The local D1's file, which wrangler keeps under .wrangler/ in the repository. metadata.sqlite is
 * wrangler's own. Changing database_id leaves the old database behind: the newest file is in use.
 */
export function localD1Path(repoRoot: string): string {
  const dir = join(
    repoRoot,
    ".wrangler",
    "state",
    "v3",
    "d1",
    "miniflare-D1DatabaseObject",
  );
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter(
      (f) => f.endsWith(".sqlite") && f !== "metadata.sqlite",
    );
  } catch {
    // No local database yet.
  }
  if (!files.length)
    throw new Error(
      "no local D1 database: run `npm run db:migrate:local` at the repository root first",
    );
  const newest = files
    .map((f) => ({
      path: join(dir, f),
      modified: statSync(join(dir, f)).mtimeMs,
    }))
    .sort((a, b) => b.modified - a.modified)[0];
  return newest.path;
}

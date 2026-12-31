// Fetch every followed source once, and store what's new:
//
//   npm run fetch --prefix fetcher           the real D1, as GitHub Actions does every 6 hours
//   npm run fetch:local --prefix fetcher     the local D1 that `npm run dev:api` uses
//
// With `-- --stale` after either, only sources never fetched, or not in the last 12 hours.
//
// The real D1 needs CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN and D1_DATABASE_ID; YouTube
// channels need YOUTUBE_API_KEY. Locally they come from fetcher/.env, in Actions from Secrets.

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { d1Http, localD1Path, openSqlite, type Database } from "./db.ts";
import { fetchAll, type Outcome } from "./fetch-all.ts";

const local = process.argv.includes("--local");
const onlyStale = process.argv.includes("--stale");

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(
      `${name} is not set: put it in fetcher/.env, or in the environment`,
    );
    process.exit(1);
  }
  return value;
}

let db: Database & { close?(): void };
if (local) {
  const path = localD1Path(join(import.meta.dirname, "..", ".."));
  console.log(`Local D1: ${path}`);
  db = await openSqlite(path);
} else {
  db = d1Http({
    accountId: required("CLOUDFLARE_ACCOUNT_ID"),
    databaseId: required("D1_DATABASE_ID"),
    token: required("CLOUDFLARE_API_TOKEN"),
  });
}

const youtubeKey = process.env.YOUTUBE_API_KEY?.trim() || null;
const LABEL: Record<Outcome["result"], string> = {
  added: "new",
  unchanged: "same",
  not_modified: "304",
  failed: "FAIL",
  skipped: "skip",
};

const started = Date.now();
const outcomes = await fetchAll(db, {
  youtubeKey,
  onlyStale,
  onOutcome: (o) => {
    const detail =
      o.result === "added" ? `+${o.added}` : o.error ? `: ${o.error}` : "";
    console.log(`${LABEL[o.result].padEnd(4)} ${o.title} ${detail}`.trimEnd());
  },
});
db.close?.();

const count = (result: Outcome["result"]) =>
  outcomes.filter((o) => o.result === result).length;
const added = outcomes.reduce((sum, o) => sum + o.added, 0);
const line =
  `${outcomes.length} sources in ${((Date.now() - started) / 1000).toFixed(1)}s: ` +
  `${added} new items from ${count("added")}, ${count("unchanged") + count("not_modified")} unchanged, ` +
  `${count("failed")} failed, ${count("skipped")} skipped.`;
console.log(line);

// In GitHub Actions, the same on the run's page, with the failures listed.
if (process.env.GITHUB_STEP_SUMMARY) {
  const failures = outcomes.filter(
    (o) => o.result === "failed" || o.result === "skipped",
  );
  const rows = failures.map(
    (o) =>
      `| ${o.title.replace(/\|/g, "\\|")} | ${LABEL[o.result]} | ${(o.error ?? "").replace(/\|/g, "\\|")} |`,
  );
  const table = rows.length
    ? `\n\n| Source | | Why |\n| --- | --- | --- |\n${rows.join("\n")}`
    : "";
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Fetch\n\n${line}${table}\n`,
  );
}

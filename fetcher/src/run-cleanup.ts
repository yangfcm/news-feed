// Delete items that are over a year old and not among their source's newest 100:
//
//   npm run cleanup --prefix fetcher           the real D1, as GitHub Actions does every week
//   npm run cleanup:local --prefix fetcher     the local D1 that `npm run dev:api` uses
//
// With `-- --dry-run` after either, only says what would be deleted.

import { appendFileSync } from "node:fs";
import { cleanup } from "./cleanup.ts";
import { openDatabase } from "./open.ts";

const dryRun = process.argv.includes("--dry-run");
const db = await openDatabase(process.argv.includes("--local"));
const cleaned = await cleanup(db, { dryRun });
db.close?.();

for (const { title, items } of cleaned) console.log(`-${items} ${title}`);
const total = cleaned.reduce((sum, c) => sum + c.items, 0);
const line = `${dryRun ? "Would delete" : "Deleted"} ${total} old items from ${cleaned.length} sources.`;
console.log(line);

if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Cleanup\n\n${line}\n`);

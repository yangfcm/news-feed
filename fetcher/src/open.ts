// Opens the database a script was asked for: the local D1 with --local, else the real one.

import { join } from "node:path";
import { d1Http, localD1Path, openSqlite, type Database } from "./db.ts";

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

export async function openDatabase(
  local: boolean,
): Promise<Database & { close?(): void }> {
  if (local) {
    const path = localD1Path(join(import.meta.dirname, "..", ".."));
    console.log(`Local D1: ${path}`);
    return openSqlite(path);
  }
  return d1Http({
    accountId: required("CLOUDFLARE_ACCOUNT_ID"),
    databaseId: required("D1_DATABASE_ID"),
    token: required("CLOUDFLARE_API_TOKEN"),
  });
}

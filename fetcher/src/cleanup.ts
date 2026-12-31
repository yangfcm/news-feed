// Deletes old items. A source keeps everything from the last year, however many that is, and
// always its newest 100, however old. An item goes only when it is outside both.

import type { Database } from "./db.ts";
import { isoSeconds } from "./text.ts";

/** At least MAX_ITEMS in parse.ts, or a fetch would bring back what was deleted. */
export const KEEP_NEWEST = 100;

export type Cleaned = { title: string; items: number };

const EXPIRED = `SELECT id, feed_id FROM (
    SELECT id, feed_id, published_at,
      row_number() OVER (PARTITION BY feed_id ORDER BY published_at DESC, id DESC) AS newest
    FROM items
  ) WHERE newest > ? AND published_at < ?`;

/** How many items each source loses. With dryRun, only counts them. */
export async function cleanup(
  db: Database,
  { now = new Date(), dryRun = false }: { now?: Date; dryRun?: boolean } = {},
): Promise<Cleaned[]> {
  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
  const params = [KEEP_NEWEST, isoSeconds(yearAgo)];

  const cleaned = await db.all<Cleaned>(
    `SELECT f.title, count(*) AS items FROM (${EXPIRED}) e JOIN feeds f ON f.id = e.feed_id
     GROUP BY f.id ORDER BY items DESC, f.title`,
    params,
  );
  if (cleaned.length && !dryRun)
    await db.batch([
      { sql: `DELETE FROM items WHERE id IN (SELECT id FROM (${EXPIRED}))`, params },
    ]);
  return cleaned;
}

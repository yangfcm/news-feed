/** As often as the scheduled fetch runs: a source older than this has been missing out on it. */
const STALE_AFTER_MS = 12 * 3600_000;

/** Whether a source's items are out of date: never fetched, or last fetched 12 hours ago or more. */
export function isStale(fetchedAt: string | null, now: Date): boolean {
  return !fetchedAt || now.getTime() - Date.parse(fetchedAt) >= STALE_AFTER_MS;
}

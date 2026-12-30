// Days in the reader's time zone. Items are stored in UTC; a "day" is a day where the reader is,
// so 30 December in Sydney starts at 13:00 UTC on the 29th, or 14:00 in winter. The browser sends
// its time zone, such as Australia/Sydney, and these turn its days into UTC ranges and back.

const HOUR = 3600_000;
const DAY = 24 * HOUR;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A formatter that gives a moment's date and time on the clocks of `timeZone`. */
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Whether this is a time zone name the runtime knows, such as Australia/Sydney or UTC. */
export function isTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    formatter(value);
    return true;
  } catch {
    return false;
  }
}

/** How far the zone's clocks are ahead of UTC at a moment, in milliseconds: 11 hours in a Sydney summer. */
export function offsetAt(timeZone: string, ms: number): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatter(timeZone).formatToParts(new Date(ms))) parts[type] = Number(value);
  const wallClock = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wallClock - Math.floor(ms / 1000) * 1000;
}

/** The date, YYYY-MM-DD, that a moment falls on in the zone. */
export function localDate(timeZone: string, ms: number): string {
  return new Date(ms + offsetAt(timeZone, ms)).toISOString().slice(0, 10);
}

/** When a date begins in the zone: its local midnight, as a UTC moment. */
export function startOfDay(timeZone: string, date: string): number {
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  // Midnight there is midnight UTC minus the offset; the offset is the one in force at that
  // moment, which a second look gets right when the clocks change during the day.
  const guess = midnightUtc - offsetAt(timeZone, midnightUtc);
  return midnightUtc - offsetAt(timeZone, guess);
}

/** Whether this is a real date written YYYY-MM-DD. */
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(value);
}

/** The date `days` after (or before) another. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** Whole days from one date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/** A UTC moment in the one format the database stores. */
export function toIso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

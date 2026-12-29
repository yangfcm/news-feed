// Text helpers for feed contents: HTML to plain text, excerpts, durations and timestamps.

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ",
  mdash: "—", ndash: "–", hellip: "…", middot: "·", bull: "•",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  deg: "°", trade: "™", copy: "©", reg: "®", times: "×", eacute: "é", egrave: "è",
  agrave: "à", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß", ntilde: "ñ",
  pound: "£", euro: "€", yen: "¥",
};

/** Turn &amp;, &#8217; and their kind into the characters they stand for. */
export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      return String.fromCodePoint(code);
    }
    return ENTITIES[body] ?? ENTITIES[body.toLowerCase()] ?? match;
  });
}

const BLOCK_TAGS = /<\/?(?:p|br|div|li|ul|ol|h[1-6]|tr|td|th|section|article|blockquote|pre|figure)\b[^>]*>/gi;

/** A feed's HTML (or plain text) as readable plain text, and the address of its first image. */
export function htmlToText(html: string): { text: string; image: string | null } {
  if (!html) return { text: "", image: null };
  const img = html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
  const text = decodeEntities(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(BLOCK_TAGS, "\n")
      // Inline tags such as <a> or <em> sit inside a sentence: removed, they leave nothing behind.
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/[ \t\r\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, image: img ? decodeEntities(img[1]).trim() : null };
}

/**
 * The start of a text, on one line, at most `max` characters, ending with "…" when cut. Cut at a
 * space where there is one near the end, so English words stay whole; Chinese has no spaces and
 * is cut at the limit. Characters are counted by code point, so an emoji is never split in two.
 */
export function excerpt(text: string, max = 280): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  let cut = chars.slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.6) cut = cut.slice(0, space);
  return `${cut.trimEnd()}…`;
}

/**
 * Whole seconds from any duration spelling feeds use: "875", "14:35", "0:14:35", or ISO 8601
 * as YouTube gives it ("PT14M35S"). Null when there is none or it can't be read.
 */
export function durationToSeconds(value: string | null | undefined): number | null {
  const s = String(value ?? "").trim();
  if (!s) return null;
  const iso = s.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (iso && iso.slice(1).some(Boolean)) {
    const [, d, h, m, sec] = iso;
    return Math.round(Number(d || 0) * 86400 + Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(sec || 0));
  }
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(":").map((p) => p.trim());
  if (parts.length >= 2 && parts.length <= 3 && parts.every((p) => /^\d+(?:\.\d+)?$/.test(p))) {
    const n = parts.map(Number);
    return Math.round(n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n[0] * 60 + n[1]);
  }
  return null;
}

/** A date in the one format the database accepts: UTC, YYYY-MM-DDTHH:MM:SSZ, no milliseconds. */
export function isoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** A date as feeds write it (RFC 822 in RSS, ISO 8601 in Atom), or null when it can't be read. */
export function parseDate(value: string | null | undefined): Date | null {
  const s = String(value ?? "").trim();
  if (!s) return null;
  let d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d;
  // Some feeds write "2026-10-28 16:00:00 +1100", with a space instead of the T.
  d = new Date(s.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
}

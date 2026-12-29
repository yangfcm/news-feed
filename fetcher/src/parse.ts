// Reads an RSS or Atom feed into one shape: the source's details and its items, newest first.
// The details become a row of the feeds table, and each item a row of the items table.

import { XMLParser } from "fast-xml-parser";
import { durationToSeconds, excerpt, htmlToText, isoSeconds, parseDate } from "./text.ts";

export type ParsedItem = {
  /** The item's id in the feed: RSS guid or Atom id, else its address. */
  guid: string;
  title: string;
  url: string;
  /** UTC, YYYY-MM-DDTHH:MM:SSZ. */
  publishedAt: string;
  excerpt: string | null;
  imageUrl: string | null;
  audioUrl: string | null;
  /** YouTube's id for the video; null for any other source. */
  videoId: string | null;
  /** Seconds. */
  duration: number | null;
};

export type ParsedFeed = {
  format: "rss" | "atom" | "youtube";
  title: string;
  /** The source's own home page. */
  siteUrl: string | null;
  imageUrl: string | null;
  /** Its items carry audio: a podcast rather than a blog. */
  isPodcast: boolean;
  items: ParsedItem[];
};

export class NotAFeedError extends Error {}

/** The most items kept from one fetch. Feeds of old podcasts list hundreds of episodes. */
export const MAX_ITEMS = 50;

// Everything is read as text: a title like "2026" must not become a number.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  // Tags that may repeat are always arrays, so the code below never has to ask.
  isArray: (name) => ["item", "entry", "link", "enclosure", "media:thumbnail", "media:content"].includes(name),
});

// A parsed XML node: text, an element with attributes, or an array of either.
type Node = unknown;
type Element = Record<string, Node>;

const asArray = (node: Node): Node[] => (node == null ? [] : Array.isArray(node) ? node : [node]);
const isElement = (node: Node): node is Element => typeof node === "object" && node !== null && !Array.isArray(node);

/** The text of a node: a string, or an element's #text, or the first of an array. */
function text(node: Node): string {
  if (node == null) return "";
  if (typeof node === "string") return node.trim();
  if (Array.isArray(node)) return text(node[0]);
  if (isElement(node)) return typeof node["#text"] === "string" ? node["#text"].trim() : "";
  return String(node).trim();
}

/** An attribute of a node, or of the first of an array of them. */
function attr(node: Node, name: string): string {
  const first = Array.isArray(node) ? node[0] : node;
  return isElement(first) ? String(first[`@${name}`] ?? "").trim() : "";
}

const first = (...values: string[]): string => values.find((v) => v) ?? "";

/** An address made absolute against the feed's own, or "" when it can't be read. */
function absolute(url: string, base: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url, base).toString();
  } catch {
    return "";
  }
}

/** The human-readable link among Atom <link> elements: rel="alternate", or no rel at all. */
function alternateLink(links: Node): string {
  const list = asArray(links);
  const pick = list.find((l) => isElement(l) && (l["@rel"] ?? "alternate") === "alternate") ?? list.find((l) => typeof l === "string");
  return typeof pick === "string" ? pick.trim() : attr(pick, "href");
}

/** An item's image: media tags, an image enclosure, or iTunes artwork. */
function itemImage(item: Element): string {
  const media = asArray(item["media:content"]).find(
    (m) => isElement(m) && (m["@medium"] === "image" || String(m["@type"] ?? "").startsWith("image/")),
  );
  const enclosure = asArray(item.enclosure).find((e) => String(attr(e, "type")).startsWith("image/"));
  return first(
    attr(item["media:thumbnail"], "url"),
    attr(asArray((item["media:group"] as Element | undefined)?.["media:thumbnail"])[0], "url"),
    attr(media, "url"),
    attr(enclosure, "url"),
    attr(item["itunes:image"], "href"),
  );
}

/**
 * Read a feed. `baseUrl`, the feed's own address, resolves relative links. `now` dates the items
 * that carry no date: they count as published when first seen.
 */
export function parseFeed(xml: string, { baseUrl, now = new Date() }: { baseUrl?: string; now?: Date } = {}): ParsedFeed {
  let doc: Element;
  try {
    doc = parser.parse(xml) as Element;
  } catch (err) {
    throw new NotAFeedError(`not valid XML: ${err instanceof Error ? err.message : err}`);
  }

  const rss = isElement(doc.rss) ? (doc.rss.channel as Element | undefined) : undefined;
  const channel = rss ?? (isElement(doc["rdf:RDF"]) ? (doc["rdf:RDF"] as Element) : undefined);
  const atom = isElement(doc.feed) ? doc.feed : undefined;
  if (!channel && !atom) throw new NotAFeedError("not an RSS or Atom feed");

  let title: string;
  let siteUrl: string;
  let feedImage: string;
  let rawItems: { guid: string; title: string; url: string; date: string; html: string; image: string; audio: string; duration: string }[];

  if (channel) {
    // RSS 2.0, and RSS 1.0 (RDF), whose items sit beside the channel rather than in it.
    const meta = isElement(channel.channel) ? (channel.channel as Element) : channel;
    title = text(meta.title);
    siteUrl = asArray(meta.link).map(text).find(Boolean) ?? "";
    feedImage = first(attr(meta["itunes:image"], "href"), text((meta.image as Element | undefined)?.url));
    rawItems = asArray(channel.item).filter(isElement).map((item) => {
      const audio = asArray(item.enclosure).find((e) => attr(e, "type").startsWith("audio/") || /\.(mp3|m4a|aac|ogg|opus)(\?|$)/i.test(attr(e, "url")));
      const url = first(text(item.link), attr(item.link, "href"), text(item.guid));
      return {
        guid: text(item.guid),
        title: text(item.title),
        url,
        date: first(text(item.pubDate), text(item["dc:date"]), text(item.published)),
        html: first(text(item["content:encoded"]), text(item.description), text(item["itunes:summary"])),
        image: itemImage(item),
        audio: attr(audio, "url"),
        duration: text(item["itunes:duration"]),
      };
    });
  } else {
    const feed = atom!;
    title = text(feed.title);
    siteUrl = alternateLink(feed.link);
    feedImage = first(text(feed.logo), text(feed.icon));
    rawItems = asArray(feed.entry).filter(isElement).map((entry) => {
      const url = alternateLink(entry.link);
      const group = isElement(entry["media:group"]) ? (entry["media:group"] as Element) : undefined;
      return {
        guid: text(entry.id),
        title: text(entry.title),
        url,
        date: first(text(entry.published), text(entry.updated)),
        html: first(text(group?.["media:description"]), text(entry.content), text(entry.summary)),
        image: itemImage(entry),
        audio: "",
        duration: "",
      };
    });
  }

  const seen = new Set<string>();
  const items: ParsedItem[] = [];
  for (const raw of rawItems) {
    const url = absolute(raw.url, baseUrl);
    // No id of its own: the absolute address stands in, so the same post always gets the same id.
    const guid = raw.guid || url;
    if (!url || seen.has(guid)) continue;
    seen.add(guid);
    const body = htmlToText(raw.html);
    const words = excerpt(body.text);
    items.push({
      guid,
      // A post with no title is shown by its opening words.
      title: htmlToText(raw.title).text || excerpt(body.text, 80) || url,
      url,
      publishedAt: isoSeconds(parseDate(raw.date) ?? now),
      excerpt: words,
      imageUrl: absolute(first(raw.image, body.image ?? "", feedImage), baseUrl) || null,
      audioUrl: absolute(raw.audio, baseUrl) || null,
      videoId: null,
      duration: durationToSeconds(raw.duration),
    });
  }
  // Newest first, as the site shows them; ties keep the feed's own order.
  items.sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0));

  return {
    format: channel ? "rss" : "atom",
    title: htmlToText(title).text,
    siteUrl: absolute(siteUrl, baseUrl) || null,
    imageUrl: absolute(feedImage, baseUrl) || null,
    isPodcast: items.some((item) => item.audioUrl),
    items: items.slice(0, MAX_ITEMS),
  };
}

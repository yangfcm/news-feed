import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { MAX_ITEMS, NotAFeedError, parseFeed } from "../src/parse.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-30T00:00:00Z");

describe("RSS 2.0, a blog", () => {
  const feed = parseFeed(fixture("blog.rss.xml"), { baseUrl: "https://blog.example/feed.xml", now: NOW });

  it("reads the source's details", () => {
    assert.equal(feed.format, "rss");
    assert.equal(feed.title, "Example & Co Blog");
    assert.equal(feed.siteUrl, "https://blog.example/");
    assert.equal(feed.isPodcast, false);
  });

  it("keeps each item once, and drops one with no address", () => {
    assert.deepEqual(feed.items.map((i) => i.guid), ["post-2", "https://blog.example/posts/1"]);
  });

  it("converts dates to UTC, newest first", () => {
    assert.deepEqual(feed.items.map((i) => i.publishedAt), ["2026-12-28T22:00:00Z", "2026-12-28T09:00:00Z"]);
  });

  it("turns HTML into plain text, without adding spaces where inline tags were", () => {
    assert.equal(feed.items[0].excerpt, "Read this great piece — it’s short.");
  });

  it("prefers the full text to the description", () => {
    assert.equal(feed.items[1].excerpt, "Full text wins over the description.");
  });

  it("takes the first image in the text when the item has none of its own", () => {
    assert.equal(feed.items[0].imageUrl, "https://img.example/2.jpg");
  });

  it("makes relative links absolute, and uses the link as the id when there is no guid", () => {
    assert.equal(feed.items[1].url, "https://blog.example/posts/1");
  });
});

describe("RSS 2.0, a podcast", () => {
  const feed = parseFeed(fixture("podcast.rss.xml"), { now: NOW });

  it("is a podcast, with its cover", () => {
    assert.equal(feed.isPodcast, true);
    assert.equal(feed.imageUrl, "https://pod.example/cover.jpg");
  });

  it("reads the audio and the duration in either spelling", () => {
    assert.deepEqual(
      feed.items.map((i) => [i.audioUrl, i.duration]),
      [
        ["https://cdn.example/ep2.mp3", 3723],
        ["https://cdn.example/ep1.m4a", 948],
      ],
    );
  });

  it("keeps a title that looks like a number as text", () => {
    assert.equal(feed.items[0].title, "2026");
  });

  it("uses the episode's artwork, else the podcast's", () => {
    assert.deepEqual(feed.items.map((i) => i.imageUrl), ["https://pod.example/ep2.jpg", "https://pod.example/cover.jpg"]);
  });
});

describe("Atom", () => {
  const feed = parseFeed(fixture("channel.atom.xml"), { now: NOW });

  it("reads the source's details from the alternate link, not the self link", () => {
    assert.equal(feed.format, "atom");
    assert.equal(feed.title, "Example Channel");
    assert.equal(feed.siteUrl, "https://videos.example/channel");
  });

  it("reads YouTube-style media tags", () => {
    const [video] = feed.items;
    assert.equal(video.guid, "yt:video:abc123");
    assert.equal(video.url, "https://videos.example/watch?v=abc123");
    assert.equal(video.imageUrl, "https://img.example/abc123.jpg");
    assert.equal(video.excerpt, "What the video is about.");
  });

  it("falls back to the updated date, and to a link without rel", () => {
    const post = feed.items[1];
    assert.equal(post.publishedAt, "2026-12-27T10:00:00Z");
    assert.equal(post.url, "https://videos.example/posts/2");
  });

  it("strips HTML from titles", () => {
    assert.equal(feed.items[1].title, "An updated post");
  });
});

describe("RSS 1.0 (RDF)", () => {
  it("reads a single item, whose items sit beside the channel", () => {
    const feed = parseFeed(fixture("rdf.xml"), { now: NOW });
    assert.equal(feed.title, "Old Style");
    assert.deepEqual(feed.items.map((i) => [i.title, i.publishedAt]), [["Only item", "2026-12-20T08:00:00Z"]]);
  });
});

describe("edge cases", () => {
  const rss = (items: string) => `<rss version="2.0"><channel><title>T</title><link>https://t.example/</link>${items}</channel></rss>`;

  it("dates an item without a date as when it was first seen", () => {
    const feed = parseFeed(rss("<item><title>Undated</title><link>https://t.example/1</link></item>"), { now: NOW });
    assert.equal(feed.items[0].publishedAt, "2026-12-30T00:00:00Z");
  });

  it("titles an item without a title by its opening words", () => {
    const feed = parseFeed(rss("<item><link>https://t.example/1</link><description>Just a note.</description></item>"), { now: NOW });
    assert.equal(feed.items[0].title, "Just a note.");
  });

  it(`keeps the newest ${MAX_ITEMS} items`, () => {
    const items = Array.from({ length: 60 }, (_, n) => `<item><title>Item ${n}</title><link>https://t.example/${n}</link><pubDate>${new Date(Date.UTC(2026, 0, 1 + n)).toUTCString()}</pubDate></item>`);
    const feed = parseFeed(rss(items.join("")), { now: NOW });
    assert.equal(feed.items.length, MAX_ITEMS);
    assert.equal(feed.items[0].title, "Item 59");
    assert.equal(feed.items.at(-1)!.title, "Item 10");
  });

  it("refuses a web page", () => {
    assert.throws(() => parseFeed("<!doctype html><html><body>Hello</body></html>"), NotAFeedError);
  });

  it("refuses something that isn't XML", () => {
    assert.throws(() => parseFeed("<rss><channel><title>T</title></rss"), NotAFeedError);
  });
});

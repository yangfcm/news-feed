import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discoverFeedLinks, fetchStart, normalizeAddress, readStart, slugify, sniffFeed } from "../src/feeds.ts";
import { readCategories, readTitle } from "../src/subscriptions.ts";

describe("normalizeAddress", () => {
  it("adds https:// when there is no scheme", () => {
    assert.equal(normalizeAddress("  blog.example/feed.xml "), "https://blog.example/feed.xml");
  });
  it("keeps http and https addresses", () => {
    assert.equal(normalizeAddress("http://blog.example/rss"), "http://blog.example/rss");
  });
  it("refuses anything that can't be a web address", () => {
    for (const input of ["", "ftp://files.example/x", "javascript:alert(1)", "not an address", "intranet"]) {
      assert.equal(normalizeAddress(input), null, input);
    }
  });
});

describe("sniffFeed", () => {
  it("recognises an RSS blog, its title and its home page", () => {
    const xml = `<?xml version="1.0"?><!-- generated --><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
      <title><![CDATA[Example &amp; Co]]></title><atom:link href="https://blog.example/feed" rel="self"/>
      <link>https://blog.example/</link><item><title>Post</title></item></channel></rss>`;
    assert.deepEqual(sniffFeed(xml), { format: "rss", title: "Example & Co", siteUrl: "https://blog.example/", isPodcast: false });
  });

  it("recognises a podcast by its audio", () => {
    const xml = `<rss version="2.0"><channel><title>Pod</title><item><enclosure url="https://cdn.example/1.mp3" type="audio/mpeg"/></item></channel></rss>`;
    assert.equal(sniffFeed(xml)?.isPodcast, true);
  });

  it("recognises Atom, taking the feed's title and alternate link, not an entry's", () => {
    const xml = `\uFEFF<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">阮一峰的网络日志</title>
      <link href="https://x.example/atom.xml" rel="self"/><link rel="alternate" type="text/html" href="https://x.example/"/>
      <entry><title>An entry</title><link href="https://x.example/1"/></entry></feed>`;
    assert.deepEqual(sniffFeed(xml), { format: "atom", title: "阮一峰的网络日志", siteUrl: "https://x.example/", isPodcast: false });
  });

  it("recognises RSS 1.0", () => {
    assert.equal(sniffFeed(`<rdf:RDF xmlns:rdf="x"><channel><title>Old</title></channel></rdf:RDF>`)?.format, "rss");
  });

  it("is null for a web page or anything else", () => {
    assert.equal(sniffFeed("<!DOCTYPE html><html><head><title>Hi</title></head></html>"), null);
    assert.equal(sniffFeed("just text"), null);
  });
});

describe("discoverFeedLinks", () => {
  it("finds the feeds a page names, in any attribute order, made absolute", () => {
    const html = `<head>
      <link rel="stylesheet" href="/s.css">
      <link type="application/rss+xml" title="RSS" href="/feed.xml" rel="alternate">
      <link rel="alternate home" type="application/atom+xml" href='https://other.example/atom'>
      <link rel="alternate" type="text/html" href="/en/">
    </head>`;
    assert.deepEqual(discoverFeedLinks(html, "https://blog.example/posts/"), ["https://blog.example/feed.xml", "https://other.example/atom"]);
  });
  it("is empty when the page names none", () => {
    assert.deepEqual(discoverFeedLinks("<html><head></head></html>", "https://x.example/"), []);
  });
});

describe("slugify", () => {
  it("makes an address of a name, in any script", () => {
    assert.equal(slugify("Simon Willison's Weblog"), "simon-willison-s-weblog");
    assert.equal(slugify("阮一峰的网络日志"), "阮一峰的网络日志");
    assert.equal(slugify("!!!"), "source");
  });
  it("keeps it short", () => {
    assert.ok(Array.from(slugify("word ".repeat(40))).length <= 60);
  });
});

describe("readStart", () => {
  it("reads only the start of a long body", async () => {
    const text = await readStart(new Response("x".repeat(10_000)), 100);
    assert.equal(text.length, 100);
  });
  it("reads all of a short one", async () => {
    assert.equal(await readStart(new Response("<rss/>")), "<rss/>");
  });
});

describe("fetchStart", () => {
  /** A fetch that answers by address, and keeps the addresses asked for. */
  const fakeFetch = (answers: Record<string, () => Response>) => {
    const asked: string[] = [];
    const fn = (async (input: string | URL) => {
      asked.push(String(input));
      return answers[String(input)]?.() ?? new Response("gone", { status: 404 });
    }) as typeof fetch;
    return { fn, asked };
  };
  const redirect = (to: string) => () => new Response(null, { status: 301, headers: { Location: to } });

  it("follows redirects one by one, and tells where they ended", async () => {
    const { fn, asked } = fakeFetch({
      "https://a.example/feed": redirect("https://b.example/rss"),
      "https://b.example/rss": redirect("/rss.xml"),
      "https://b.example/rss.xml": () => new Response("<rss/>"),
    });
    assert.deepEqual(await fetchStart("https://a.example/feed", fn), { text: "<rss/>", url: "https://b.example/rss.xml" });
    assert.equal(asked.length, 3);
  });

  it("gives up on endless redirects, error answers and other schemes", async () => {
    const loop = fakeFetch({ "https://a.example/": redirect("https://a.example/") });
    assert.equal(("error" in (await fetchStart("https://a.example/", loop.fn))) && loop.asked.length, 6);
    const missing = await fetchStart("https://x.example/", fakeFetch({}).fn);
    assert.ok("error" in missing && missing.error.error === "fetch_failed");
    const ftp = await fetchStart("https://x.example/", fakeFetch({ "https://x.example/": redirect("ftp://x.example/f") }).fn);
    assert.ok("error" in ftp);
  });
});

describe("readCategories and readTitle", () => {
  it("tidies categories and drops repeats, whatever their case", () => {
    assert.deepEqual(readCategories([" Tech ", "News", "tech", "Deep  Dives"]), ["Tech", "News", "Deep Dives"]);
  });
  it("refuses categories that aren't a list of short names", () => {
    for (const value of ["Tech", [1], [""], ["x".repeat(41)], Array(21).fill("a").map((a, n) => a + n)]) {
      assert.equal(readCategories(value), null, JSON.stringify(value));
    }
  });
  it("reads a custom name, with empty meaning none", () => {
    assert.equal(readTitle("  My   blog "), "My blog");
    assert.equal(readTitle(""), null);
    assert.equal(readTitle(null), null);
    assert.equal(readTitle(5), undefined);
    assert.equal(readTitle("x".repeat(101)), undefined);
  });
});

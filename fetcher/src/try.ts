// Fetch one source and print what the fetcher makes of it, without touching the database:
//
//   npm run try --prefix fetcher -- <feed address or YouTube channel address>
//
// A YouTube channel needs YOUTUBE_API_KEY, which `npm run try` reads from fetcher/.env.

import { parseFeed, type ParsedFeed } from "./parse.ts";
import { channelRef, fetchChannel, youtubeApiKey } from "./youtube.ts";

const url = process.argv[2];
if (!url) {
  console.error("usage: npm run try --prefix fetcher -- <feed address or YouTube channel address>");
  process.exit(2);
}

let feed: ParsedFeed;
if (channelRef(url)) {
  feed = await fetchChannel(url, { key: youtubeApiKey() });
} else {
  const response = await fetch(url, { headers: { "User-Agent": "news-feed-fetcher" } });
  if (!response.ok) {
    console.error(`${url}: HTTP ${response.status}`);
    process.exit(1);
  }
  // response.url is the address after any redirect, which is what relative links are relative to.
  feed = parseFeed(await response.text(), { baseUrl: response.url });
}

const { items, ...details } = feed;
console.log(details);
console.log(`${items.length} items. The newest three:`);
console.log(items.slice(0, 3));

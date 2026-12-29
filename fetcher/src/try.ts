// Fetch one feed and print what the parser makes of it, without touching the database:
//
//   npm run try --prefix fetcher -- <feed address>

import { parseFeed } from "./parse.ts";

const url = process.argv[2];
if (!url) {
  console.error("usage: npm run try --prefix fetcher -- <feed address>");
  process.exit(2);
}

const response = await fetch(url, { headers: { "User-Agent": "news-feed-fetcher" } });
if (!response.ok) {
  console.error(`${url}: HTTP ${response.status}`);
  process.exit(1);
}
// response.url is the address after any redirect, which is what relative links are relative to.
const { items, ...details } = parseFeed(await response.text(), { baseUrl: response.url });
console.log(details);
console.log(`${items.length} items. The newest three:`);
console.log(items.slice(0, 3));

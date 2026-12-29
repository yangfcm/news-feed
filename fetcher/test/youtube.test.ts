// The YouTube module against a stand-in for the API: each test says what the API answers, and
// checks what is asked and what comes out. No network, no key.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bestThumbnail, channelRef, fetchChannel, resolveChannel, YouTubeError, youtubeApiKey } from "../src/youtube.ts";

const CHANNEL_ID = "UC" + "a".repeat(22);
const KEY = "test-key";

/** A fetch that answers from `routes` by path, and records every request. */
function fakeFetch(routes: Record<string, (params: URLSearchParams) => unknown>, pages: Record<string, string> = {}) {
  const calls: URL[] = [];
  const fn = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    if (pages[url.toString()] !== undefined) return new Response(pages[url.toString()]);
    const endpoint = url.pathname.split("/").pop()!;
    const route = routes[endpoint];
    if (!route) return Response.json({ error: { message: `no route for ${endpoint}` } }, { status: 404 });
    const body = route(url.searchParams);
    return body instanceof Response ? body : Response.json(body);
  }) as typeof fetch;
  return { fn, calls };
}

const channelsAnswer = {
  items: [
    {
      id: CHANNEL_ID,
      snippet: { title: "Example Channel", thumbnails: { default: { url: "https://img.example/small.jpg" }, high: { url: "https://img.example/big.jpg" } } },
      contentDetails: { relatedPlaylists: { uploads: "UU" + "a".repeat(22) } },
    },
  ],
};

describe("channelRef", () => {
  it("reads every kind of channel address", () => {
    assert.deepEqual(channelRef(`https://www.youtube.com/channel/${CHANNEL_ID}`), { id: CHANNEL_ID });
    assert.deepEqual(channelRef("https://www.youtube.com/@some-one/videos"), { handle: "@some-one" });
    assert.deepEqual(channelRef("https://m.youtube.com/user/OldName"), { username: "OldName" });
    assert.deepEqual(channelRef("https://youtube.com/c/Custom"), { page: "https://www.youtube.com/c/Custom" });
  });
  it("is null for anything else", () => {
    for (const address of ["https://www.youtube.com/watch?v=abc", "https://blog.example/@me", "not a url", "https://www.youtube.com/"]) {
      assert.equal(channelRef(address), null, address);
    }
  });
});

describe("resolveChannel", () => {
  it("looks a handle up with forHandle, and names the channel by its id", async () => {
    const { fn, calls } = fakeFetch({ channels: () => channelsAnswer });
    const channel = await resolveChannel("https://www.youtube.com/@example", { key: KEY, fetch: fn });
    assert.equal(calls[0].searchParams.get("forHandle"), "@example");
    assert.equal(calls[0].searchParams.get("key"), KEY);
    assert.deepEqual(channel, {
      id: CHANNEL_ID,
      title: "Example Channel",
      url: `https://www.youtube.com/channel/${CHANNEL_ID}`,
      imageUrl: "https://img.example/big.jpg",
      uploadsPlaylist: "UU" + "a".repeat(22),
    });
  });

  it("looks an old /user/ address up with forUsername", async () => {
    const { fn, calls } = fakeFetch({ channels: () => channelsAnswer });
    await resolveChannel("https://www.youtube.com/user/OldName", { key: KEY, fetch: fn });
    assert.equal(calls[0].searchParams.get("forUsername"), "OldName");
  });

  it("finds a /c/ address's id in its page, then looks that up", async () => {
    const page = `<html><link rel="canonical" href="https://www.youtube.com/channel/${CHANNEL_ID}"></html>`;
    const { fn, calls } = fakeFetch({ channels: () => channelsAnswer }, { "https://www.youtube.com/c/Custom": page });
    await resolveChannel("https://www.youtube.com/c/Custom", { key: KEY, fetch: fn });
    assert.equal(calls[1].searchParams.get("id"), CHANNEL_ID);
  });

  it("says so when there is no such channel", async () => {
    const { fn } = fakeFetch({ channels: () => ({ items: [] }) });
    await assert.rejects(resolveChannel("https://www.youtube.com/@nobody", { key: KEY, fetch: fn }), YouTubeError);
  });

  it("passes on the API's error, without the key", async () => {
    const { fn } = fakeFetch({ channels: () => Response.json({ error: { message: "API key not valid." } }, { status: 400 }) });
    await assert.rejects(resolveChannel("https://www.youtube.com/@example", { key: KEY, fetch: fn }), (err: Error) => {
      assert.match(err.message, /API key not valid/);
      assert.doesNotMatch(err.message, new RegExp(KEY));
      return true;
    });
  });
});

describe("fetchChannel", () => {
  const video = (id: string, publishedAt: string, extra: object = {}) => ({
    id,
    snippet: {
      title: `Video ${id}`,
      description: `About ${id}.`,
      publishedAt,
      thumbnails: { medium: { url: `https://img.example/${id}-m.jpg` }, maxres: { url: `https://img.example/${id}-max.jpg` } },
      liveBroadcastContent: "none",
      ...extra,
    },
    contentDetails: { duration: "PT1H2M3S" },
  });

  it("turns the newest uploads into items, newest first", async () => {
    const { fn, calls } = fakeFetch({
      channels: () => channelsAnswer,
      playlistItems: () => ({ items: [{ contentDetails: { videoId: "v1" } }, { contentDetails: { videoId: "v2" } }, { contentDetails: { videoId: "v2" } }] }),
      videos: () => ({ items: [video("v1", "2026-12-27T10:00:00Z"), video("v2", "2026-12-28T10:00:00.000Z")] }),
    });
    const feed = await fetchChannel("https://www.youtube.com/@example", { key: KEY, fetch: fn });

    assert.equal(feed.format, "youtube");
    assert.equal(feed.title, "Example Channel");
    assert.equal(feed.channel.id, CHANNEL_ID);
    assert.equal(calls.find((c) => c.pathname.endsWith("videos"))!.searchParams.get("id"), "v1,v2");
    assert.deepEqual(feed.items[0], {
      guid: "v2",
      title: "Video v2",
      url: "https://www.youtube.com/watch?v=v2",
      publishedAt: "2026-12-28T10:00:00Z",
      excerpt: "About v2.",
      imageUrl: "https://img.example/v2-max.jpg",
      audioUrl: null,
      videoId: "v2",
      duration: 3723,
    });
    assert.deepEqual(feed.items.map((i) => i.guid), ["v2", "v1"]);
  });

  it("leaves out a premiere or live stream that hasn't started", async () => {
    const { fn } = fakeFetch({
      channels: () => channelsAnswer,
      playlistItems: () => ({ items: [{ contentDetails: { videoId: "v1" } }, { contentDetails: { videoId: "soon" } }] }),
      videos: () => ({ items: [video("v1", "2026-12-27T10:00:00Z"), video("soon", "2026-12-31T10:00:00Z", { liveBroadcastContent: "upcoming" })] }),
    });
    const feed = await fetchChannel("https://www.youtube.com/@example", { key: KEY, fetch: fn });
    assert.deepEqual(feed.items.map((i) => i.guid), ["v1"]);
  });

  it("asks for no video details when the channel has no uploads", async () => {
    const { fn, calls } = fakeFetch({ channels: () => channelsAnswer, playlistItems: () => ({ items: [] }) });
    const feed = await fetchChannel("https://www.youtube.com/@example", { key: KEY, fetch: fn });
    assert.deepEqual(feed.items, []);
    assert.equal(calls.some((c) => c.pathname.endsWith("videos")), false);
  });
});

describe("helpers", () => {
  it("picks the largest thumbnail", () => {
    assert.equal(bestThumbnail({ default: { url: "s" }, high: { url: "h" } }), "h");
    assert.equal(bestThumbnail(undefined), null);
  });
  it("needs the API key", () => {
    assert.throws(() => youtubeApiKey({}), YouTubeError);
    assert.equal(youtubeApiKey({ YOUTUBE_API_KEY: " k " }), "k");
  });
});

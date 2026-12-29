// YouTube channels, through the YouTube Data API: a channel's address -> its id and details ->
// its uploads playlist -> the details of its newest videos. The result has the same shape as a
// parsed feed, so the rest of the fetcher treats a channel like any other source.
//
// Cost, in quota units of the API's free 10,000 a day: 1 to find the channel, 1 for its
// uploads, 1 for the details of up to 50 videos. About 3 a channel per fetch.

import { MAX_ITEMS, type ParsedFeed, type ParsedItem } from "./parse.ts";
import { durationToSeconds, excerpt, isoSeconds, parseDate } from "./text.ts";

export const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";

export class YouTubeError extends Error {}

/** The API key, from YOUTUBE_API_KEY: fetcher/.env locally, a GitHub Secret in Actions. */
export function youtubeApiKey(env: NodeJS.ProcessEnv = process.env): string {
  const key = env.YOUTUBE_API_KEY?.trim();
  if (!key) throw new YouTubeError("YOUTUBE_API_KEY is not set: put it in fetcher/.env, or in the environment");
  return key;
}

/** How a channel's address names it. */
export type ChannelRef =
  | { id: string } // youtube.com/channel/UC…
  | { handle: string } // youtube.com/@name
  | { username: string } // youtube.com/user/name, the old kind
  | { page: string }; // youtube.com/c/name and the like: only the page itself knows the id

/** How the address names the channel, or null when it isn't a YouTube channel's address. */
export function channelRef(address: string): ChannelRef | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!/^(www\.|m\.)?youtube\.com$/.test(url.hostname)) return null;
  const [first, second] = url.pathname.split("/").filter(Boolean);
  if (!first) return null;
  if (first === "channel" && second && /^UC[\w-]{22}$/.test(second)) return { id: second };
  if (first.startsWith("@") && first.length > 1) return { handle: decodeURIComponent(first) };
  if (first === "user" && second) return { username: second };
  if (first === "c" && second) return { page: `https://www.youtube.com/c/${second}` };
  return null;
}

type Fetch = typeof fetch;
type Options = { key: string; fetch?: Fetch; now?: Date };

/** A call to the API. Its errors name the problem but never include the key. */
async function api<T>(fetchFn: Fetch, endpoint: string, params: Record<string, string>, key: string): Promise<T> {
  const response = await fetchFn(`${YOUTUBE_API}/${endpoint}?${new URLSearchParams({ ...params, key })}`);
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!response.ok) throw new YouTubeError(`YouTube ${endpoint}: ${body?.error?.message ?? `HTTP ${response.status}`}`);
  return body as T;
}

type Thumbnails = Partial<Record<"maxres" | "standard" | "high" | "medium" | "default", { url?: string }>>;

/** The largest thumbnail there is. */
export function bestThumbnail(thumbnails: Thumbnails | undefined): string | null {
  for (const size of ["maxres", "standard", "high", "medium", "default"] as const) {
    const url = thumbnails?.[size]?.url;
    if (url) return url;
  }
  return null;
}

type ChannelResponse = {
  items?: {
    id: string;
    snippet?: { title?: string; customUrl?: string; thumbnails?: Thumbnails };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }[];
};

export type Channel = {
  id: string;
  title: string;
  /** The channel's page, by its id: the same however the user wrote the address. */
  url: string;
  imageUrl: string | null;
  uploadsPlaylist: string;
};

/** Find a channel and its details from its address. */
export async function resolveChannel(address: string, { key, fetch: fetchFn = fetch }: Options): Promise<Channel> {
  const ref = channelRef(address);
  if (!ref) throw new YouTubeError(`not a YouTube channel's address: ${address}`);

  let lookup: Record<string, string>;
  if ("id" in ref) lookup = { id: ref.id };
  else if ("handle" in ref) lookup = { forHandle: ref.handle };
  else if ("username" in ref) lookup = { forUsername: ref.username };
  else lookup = { id: await channelIdFromPage(ref.page, fetchFn) };

  const data = await api<ChannelResponse>(fetchFn, "channels", { part: "snippet,contentDetails", ...lookup }, key);
  const channel = data.items?.[0];
  if (!channel) throw new YouTubeError(`no YouTube channel at ${address}`);
  return {
    id: channel.id,
    title: channel.snippet?.title?.trim() || channel.id,
    url: `https://www.youtube.com/channel/${channel.id}`,
    imageUrl: bestThumbnail(channel.snippet?.thumbnails),
    // The uploads playlist is the channel id with UC swapped for UU, when the API doesn't say.
    uploadsPlaylist: channel.contentDetails?.relatedPlaylists?.uploads ?? `UU${channel.id.slice(2)}`,
  };
}

/** The channel id written in a channel page, for the kinds of address the API can't look up. */
async function channelIdFromPage(page: string, fetchFn: Fetch): Promise<string> {
  const response = await fetchFn(page, { headers: { "Accept-Language": "en" } });
  if (!response.ok) throw new YouTubeError(`${page}: HTTP ${response.status}`);
  const html = await response.text();
  const found =
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) ??
    html.match(/"externalId":"(UC[\w-]{22})"/) ??
    html.match(/"channelId":"(UC[\w-]{22})"/);
  if (!found) throw new YouTubeError(`no channel id in ${page}`);
  return found[1];
}

type PlaylistResponse = { items?: { contentDetails?: { videoId?: string } }[] };

type VideosResponse = {
  items?: {
    id: string;
    snippet?: { title?: string; description?: string; publishedAt?: string; thumbnails?: Thumbnails; liveBroadcastContent?: string };
    contentDetails?: { duration?: string };
  }[];
};

/** A channel's details and its newest videos, in the same shape as a parsed feed. */
export async function fetchChannel(address: string, options: Options): Promise<ParsedFeed & { channel: Channel }> {
  const { key, fetch: fetchFn = fetch, now = new Date() } = options;
  const channel = await resolveChannel(address, options);

  // One page of the uploads playlist: the newest 50, which is as many as a fetch keeps.
  const playlist = await api<PlaylistResponse>(
    fetchFn,
    "playlistItems",
    { part: "contentDetails", playlistId: channel.uploadsPlaylist, maxResults: String(MAX_ITEMS) },
    key,
  );
  const ids = [...new Set((playlist.items ?? []).map((i) => i.contentDetails?.videoId).filter((id): id is string => !!id))];

  const items: ParsedItem[] = [];
  if (ids.length) {
    // videos.list gives the real publish time and the duration; up to 50 ids in one call.
    const videos = await api<VideosResponse>(fetchFn, "videos", { part: "snippet,contentDetails", id: ids.join(",") }, key);
    for (const video of videos.items ?? []) {
      const snippet = video.snippet ?? {};
      // A scheduled premiere or live stream has nothing to watch yet.
      if (snippet.liveBroadcastContent === "upcoming") continue;
      items.push({
        guid: video.id,
        title: snippet.title?.trim() || video.id,
        url: `https://www.youtube.com/watch?v=${video.id}`,
        publishedAt: isoSeconds(parseDate(snippet.publishedAt) ?? now),
        excerpt: excerpt(snippet.description ?? ""),
        imageUrl: bestThumbnail(snippet.thumbnails) ?? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
        audioUrl: null,
        videoId: video.id,
        duration: durationToSeconds(video.contentDetails?.duration),
      });
    }
  }
  items.sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0));

  return {
    format: "youtube",
    title: channel.title,
    siteUrl: channel.url,
    imageUrl: channel.imageUrl,
    isPodcast: false,
    items: items.slice(0, MAX_ITEMS),
    channel,
  };
}

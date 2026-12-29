// YouTube channels, through the YouTube Data API: a channel's address -> its id and details ->
// its uploads playlist -> the details of its newest videos. The result has the same shape as a
// parsed feed, so the rest of the fetcher treats a channel like any other source.
//
// Cost, in quota units of the API's free 10,000 a day: 1 to find the channel, 1 for its
// uploads, 1 for the details of up to 50 videos. About 3 a channel per fetch.

import {
  bestThumbnail,
  type Channel,
  resolveChannel,
  type Thumbnails,
  YouTubeError,
  youtubeApi,
  type YouTubeOptions,
} from "../../shared/youtube-channel.ts";
import { MAX_ITEMS, type ParsedFeed, type ParsedItem } from "./parse.ts";
import { durationToSeconds, excerpt, isoSeconds, parseDate } from "./text.ts";

// The channel lookup lives in shared/, used by the Worker too; re-exported for the fetcher's callers.
export { bestThumbnail, channelRef, resolveChannel, YouTubeError, type Channel } from "../../shared/youtube-channel.ts";

/** The API key, from YOUTUBE_API_KEY: fetcher/.env locally, a GitHub Secret in Actions. */
export function youtubeApiKey(env: NodeJS.ProcessEnv = process.env): string {
  const key = env.YOUTUBE_API_KEY?.trim();
  if (!key) throw new YouTubeError("YOUTUBE_API_KEY is not set: put it in fetcher/.env, or in the environment");
  return key;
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
export async function fetchChannel(address: string, options: YouTubeOptions & { now?: Date }): Promise<ParsedFeed & { channel: Channel }> {
  const { now = new Date() } = options;
  const channel = await resolveChannel(address, options);

  // One page of the uploads playlist: the newest 50, which is as many as a fetch keeps.
  const playlist = await youtubeApi<PlaylistResponse>(
    "playlistItems",
    { part: "contentDetails", playlistId: channel.uploadsPlaylist, maxResults: String(MAX_ITEMS) },
    options,
  );
  const ids = [...new Set((playlist.items ?? []).map((i) => i.contentDetails?.videoId).filter((id): id is string => !!id))];

  const items: ParsedItem[] = [];
  if (ids.length) {
    // videos.list gives the real publish time and the duration; up to 50 ids in one call.
    const videos = await youtubeApi<VideosResponse>("videos", { part: "snippet,contentDetails", id: ids.join(",") }, options);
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

// Finding a YouTube channel from its address, through the YouTube Data API. Shared by the
// Worker, which uses it when someone adds a channel, and the fetcher, which fetches its videos.
// It needs nothing but fetch, so it runs in both.

export const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";

export class YouTubeError extends Error {}

/** How a channel's address names it. */
export type ChannelRef =
  | { id: string } // youtube.com/channel/UC…, or the channel's feed: feeds/videos.xml?channel_id=UC…
  | { handle: string } // youtube.com/@name
  | { username: string } // youtube.com/user/name, the old kind
  | { page: string }; // youtube.com/c/name and the like: only the page itself knows the id

const CHANNEL_ID = /^UC[\w-]{22}$/;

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
  if (first === "channel" && second && CHANNEL_ID.test(second)) return { id: second };
  if (first === "feeds" && second === "videos.xml") {
    const id = url.searchParams.get("channel_id") ?? "";
    return CHANNEL_ID.test(id) ? { id } : null;
  }
  if (first.startsWith("@") && first.length > 1) return { handle: decodeURIComponent(first) };
  if (first === "user" && second) return { username: second };
  if (first === "c" && second) return { page: `https://www.youtube.com/c/${second}` };
  return null;
}

export type Thumbnails = Partial<Record<"maxres" | "standard" | "high" | "medium" | "default", { url?: string }>>;

/** The largest thumbnail there is. */
export function bestThumbnail(thumbnails: Thumbnails | undefined): string | null {
  for (const size of ["maxres", "standard", "high", "medium", "default"] as const) {
    const url = thumbnails?.[size]?.url;
    if (url) return url;
  }
  return null;
}

export type YouTubeOptions = {
  key: string;
  fetch?: typeof fetch;
  /** Where the API is; tests point it at a stand-in. */
  apiBase?: string;
};

/** A call to the API. Its errors name the problem but never include the key. */
export async function youtubeApi<T>(endpoint: string, params: Record<string, string>, options: YouTubeOptions): Promise<T> {
  const { key, fetch: fetchFn = fetch, apiBase = YOUTUBE_API } = options;
  const response = await fetchFn(`${apiBase}/${endpoint}?${new URLSearchParams({ ...params, key })}`);
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!response.ok) throw new YouTubeError(`YouTube ${endpoint}: ${body?.error?.message ?? `HTTP ${response.status}`}`);
  return body as T;
}

type ChannelResponse = {
  items?: {
    id: string;
    snippet?: { title?: string; thumbnails?: Thumbnails };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }[];
};

export type Channel = {
  id: string;
  title: string;
  /** The channel's page, by its id: the same however the address was written. */
  url: string;
  imageUrl: string | null;
  uploadsPlaylist: string;
};

/** Find a channel and its details from its address. About 1 quota unit. */
export async function resolveChannel(address: string, options: YouTubeOptions): Promise<Channel> {
  const ref = channelRef(address);
  if (!ref) throw new YouTubeError(`not a YouTube channel's address: ${address}`);

  let lookup: Record<string, string>;
  if ("id" in ref) lookup = { id: ref.id };
  else if ("handle" in ref) lookup = { forHandle: ref.handle };
  else if ("username" in ref) lookup = { forUsername: ref.username };
  else lookup = { id: await channelIdFromPage(ref.page, options.fetch ?? fetch) };

  const data = await youtubeApi<ChannelResponse>("channels", { part: "snippet,contentDetails", ...lookup }, options);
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
async function channelIdFromPage(page: string, fetchFn: typeof fetch): Promise<string> {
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

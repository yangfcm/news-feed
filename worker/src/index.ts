// The Worker behind /api/*. Cloudflare serves the website's files without running it, except a
// request that matches no file, which comes here too and is handed back to the files.
//
//   GET /api/health                       Whether the Worker is up and can reach the database.
//   GET /api/me                           The signed-in user, made on their first visit.
//   GET, POST /api/subscriptions          The user's subscriptions; follow a source.
//   PATCH, DELETE /api/subscriptions/:id  Change or stop following a subscription.
//   GET /api/calendar                     How many items each day has.
//   GET /api/days/:date                   A day's items.
//   GET /api/sources/:slug/items          A source's items, a page at a time.
//
// Every route but /api/health needs a Firebase ID token for a verified email, sent as
// Authorization: Bearer <token>.

import { authenticate } from "./auth.ts";
import { requestFetch } from "./dispatch.ts";
import { corsHeaders, error, json } from "./http.ts";
import { calendar, day, sourceItems } from "./items.ts";
import { addSubscription, listSubscriptions, removeSubscription, updateSubscription } from "./subscriptions.ts";

export interface Env {
  DB: D1Database;
  /** The website's files in web/out. */
  ASSETS: Fetcher;
  /** The Firebase project whose ID tokens are accepted. */
  FIREBASE_PROJECT_ID: string;
  /** "true" accepts the Firebase Auth emulator's unsigned tokens, for requests to localhost only. */
  FIREBASE_AUTH_EMULATOR?: string;
  /** An origin allowed to call the API from another port, such as http://localhost:3000. */
  DEV_ALLOWED_ORIGIN?: string;
  /** A YouTube Data API key, for adding YouTube channels. A secret: .dev.vars locally. */
  YOUTUBE_API_KEY?: string;
  /** Where the YouTube API is. Only tests set it, to a stand-in. */
  YOUTUBE_API_BASE?: string;
  /** Lets the Worker start the fetch workflow when someone follows a new or out-of-date source. A secret. */
  GITHUB_DISPATCH_TOKEN?: string;
  /** The repository whose workflow that is, as owner/name. */
  GITHUB_REPOSITORY?: string;
  /** Where the GitHub API is. Only tests set it, to a stand-in. */
  GITHUB_API_BASE?: string;
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    // A page that doesn't exist: the files answer it with the site's 404 page.
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (url.pathname === "/api/health") {
      // Reaches the database without telling the world anything, such as how many users there are.
      await env.DB.prepare("SELECT 1").first();
      return json({ ok: true }, 200);
    }

    const cors = corsHeaders(request, env.DEV_ALLOWED_ORIGIN);
    if (request.method === "OPTIONS" && cors) return new Response(null, { status: 204, headers: cors });

    // The path after /api/, with or without a trailing slash: route, then an id, then what of it.
    const [route, id, extra, ...rest] = url.pathname.replace(/\/+$/, "").split("/").slice(2);
    const allowed = rest.length ? null : methodsFor(route, id, extra);
    if (!allowed) return error(404, "not_found", undefined, cors);
    if (!allowed.includes(request.method)) return error(405, "method_not_allowed", undefined, { ...cors, Allow: allowed.join(", ") });

    const auth = await authenticate(request, env, cors);
    if ("response" in auth) return auth.response;
    const userId = auth.user.id;

    if (route === "me") return json({ user: auth.user }, 200, cors);
    if (route === "calendar") return calendar(url, env.DB, userId, cors);
    if (route === "days") return day(url, env.DB, userId, id, cors);
    if (route === "sources") {
      let slug: string;
      try {
        slug = decodeURIComponent(id);
      } catch {
        return error(404, "not_subscribed", undefined, cors);
      }
      return sourceItems(url, env.DB, userId, slug, cors);
    }
    if (!id && request.method === "GET") return listSubscriptions(env.DB, userId, cors);
    if (!id) {
      const deps = { youtube: { key: env.YOUTUBE_API_KEY, apiBase: env.YOUTUBE_API_BASE } };
      // After the response: adding a source doesn't wait for GitHub.
      const onStaleSource = () =>
        ctx.waitUntil(
          requestFetch({ token: env.GITHUB_DISPATCH_TOKEN, repository: env.GITHUB_REPOSITORY, apiBase: env.GITHUB_API_BASE }),
        );
      return addSubscription(request, env.DB, userId, deps, cors, onStaleSource);
    }
    const feedId = decodeURIComponent(id);
    if (request.method === "PATCH") return updateSubscription(request, env.DB, userId, feedId, cors);
    return removeSubscription(env.DB, userId, feedId, cors);
  },
} satisfies ExportedHandler<Env>;

/** The methods a path takes, or null when there is no such path. */
function methodsFor(route: string | undefined, id: string | undefined, extra: string | undefined): string[] | null {
  if (route === "me" && !id) return ["GET"];
  if (route === "subscriptions" && !extra) return id ? ["PATCH", "DELETE"] : ["GET", "POST"];
  if (route === "calendar" && !id) return ["GET"];
  if (route === "days" && id && !extra) return ["GET"];
  if (route === "sources" && id && extra === "items") return ["GET"];
  return null;
}

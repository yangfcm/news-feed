// The Worker behind /api/*. Cloudflare serves the website's files without running it, except a
// request that matches no file, which comes here too and is handed back to the files.
//
//   GET /api/health                       Whether the Worker is up and can reach the database.
//   GET /api/me                           The signed-in user, made on their first visit.
//   GET, POST /api/subscriptions          The user's subscriptions; follow a source.
//   PATCH, DELETE /api/subscriptions/:id  Change or stop following a subscription.
//
// Every route but /api/health needs a Firebase ID token for a verified email, sent as
// Authorization: Bearer <token>.

import { authenticate } from "./auth.ts";
import { corsHeaders, error, json } from "./http.ts";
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
}

export default {
  async fetch(request, env): Promise<Response> {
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

    // /api/me, /api/subscriptions or /api/subscriptions/<id>, with or without a trailing slash.
    const [route, id, extra] = url.pathname.replace(/\/+$/, "").split("/").slice(2);
    const allowed =
      route === "me" && !id ? ["GET"] : route === "subscriptions" && !extra ? (id ? ["PATCH", "DELETE"] : ["GET", "POST"]) : null;
    if (!allowed) return error(404, "not_found", undefined, cors);
    if (!allowed.includes(request.method)) return error(405, "method_not_allowed", undefined, { ...cors, Allow: allowed.join(", ") });

    const auth = await authenticate(request, env, cors);
    if ("response" in auth) return auth.response;
    const userId = auth.user.id;

    if (route === "me") return json({ user: auth.user }, 200, cors);
    if (!id && request.method === "GET") return listSubscriptions(env.DB, userId, cors);
    if (!id) {
      const deps = { youtube: { key: env.YOUTUBE_API_KEY, apiBase: env.YOUTUBE_API_BASE } };
      return addSubscription(request, env.DB, userId, deps, cors);
    }
    const feedId = decodeURIComponent(id);
    if (request.method === "PATCH") return updateSubscription(request, env.DB, userId, feedId, cors);
    return removeSubscription(env.DB, userId, feedId, cors);
  },
} satisfies ExportedHandler<Env>;

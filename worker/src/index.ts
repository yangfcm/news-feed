// The Worker behind /api/*.
//
//   GET /api/health   Whether the Worker is up and can reach the database.
//   GET /api/me       The signed-in user, made on their first visit. Needs a Firebase ID token
//                     for a verified email, sent as: Authorization: Bearer <token>.

import { InvalidTokenError, verifyIdToken } from "./token";
import { syncUser } from "./users";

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
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    // A page that doesn't exist: the files answer it with the site's 404 page.
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (url.pathname === "/api/health") {
      // Reaches the database without telling the world anything, such as how many users there are.
      await env.DB.prepare("SELECT 1").first();
      return json({ ok: true }, 200, null);
    }

    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS" && cors)
      return new Response(null, { status: 204, headers: cors });
    if (url.pathname !== "/api/me" && url.pathname !== "/api/me/")
      return json({ error: "not_found" }, 404, cors);
    if (request.method !== "GET")
      return json({ error: "method_not_allowed" }, 405, cors);
    if (!env.FIREBASE_PROJECT_ID)
      return json({ error: "not_configured" }, 500, cors);

    const token = request.headers
      .get("Authorization")
      ?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return json({ error: "unauthenticated" }, 401, cors);

    let identity;
    try {
      identity = await verifyIdToken(token, {
        projectId: env.FIREBASE_PROJECT_ID,
        // Both conditions: even if the variable were set by mistake in production, the
        // request there is not for localhost.
        emulator:
          env.FIREBASE_AUTH_EMULATOR === "true" &&
          LOCAL_HOSTS.has(url.hostname),
      });
    } catch (err) {
      if (err instanceof InvalidTokenError)
        return json({ error: "invalid_token" }, 401, cors);
      throw err;
    }
    if (!identity.emailVerified)
      return json({ error: "email_not_verified" }, 403, cors);

    const result = await syncUser(env.DB, identity);
    if ("error" in result) return json({ error: result.error }, 409, cors);
    return json({ user: result.user }, 200, cors);
  },
} satisfies ExportedHandler<Env>;

/** A JSON response that is never cached: it is about one user. */
function json(
  body: unknown,
  status: number,
  headers: Record<string, string> | null,
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/** CORS headers for the one origin allowed in development, else null. */
function corsHeaders(
  request: Request,
  env: Env,
): Record<string, string> | null {
  const origin = request.headers.get("Origin");
  if (!env.DEV_ALLOWED_ORIGIN || origin !== env.DEV_ALLOWED_ORIGIN) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    Vary: "Origin",
  };
}

// Who is asking: the Firebase ID token checked, and the user it belongs to, made on their first
// visit. Every route but /api/health starts here.

import type { Env } from "./index.ts";
import { error } from "./http.ts";
import { InvalidTokenError, verifyIdToken } from "./token.ts";
import { syncUser, type User } from "./users.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The signed-in user, or the response that refuses the request. */
export async function authenticate(
  request: Request,
  env: Env,
  cors: Record<string, string> | null,
): Promise<{ user: User } | { response: Response }> {
  if (!env.FIREBASE_PROJECT_ID) return { response: error(500, "not_configured", undefined, cors) };

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return { response: error(401, "unauthenticated", undefined, cors) };

  let identity;
  try {
    identity = await verifyIdToken(token, {
      projectId: env.FIREBASE_PROJECT_ID,
      // Both conditions: even if the variable were set by mistake in production, the request
      // there is not for localhost.
      emulator: env.FIREBASE_AUTH_EMULATOR === "true" && LOCAL_HOSTS.has(new URL(request.url).hostname),
    });
  } catch (err) {
    if (err instanceof InvalidTokenError) return { response: error(401, "invalid_token", undefined, cors) };
    throw err;
  }
  if (!identity.emailVerified) return { response: error(403, "email_not_verified", undefined, cors) };

  const result = await syncUser(env.DB, identity);
  if ("error" in result) return { response: error(409, result.error, undefined, cors) };
  return { user: result.user };
}

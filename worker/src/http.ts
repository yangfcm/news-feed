// Responses and CORS, shared by every route.

/** A JSON response that is never cached: every answer is about one user. */
export function json(body: unknown, status: number, headers: Record<string, string> | null = null): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** An error answer: a machine-readable code, and a sentence for people where it helps. */
export function error(status: number, code: string, message?: string, headers: Record<string, string> | null = null): Response {
  return json(message ? { error: code, message } : { error: code }, status, headers);
}

/** CORS headers for the one origin allowed in development (DEV_ALLOWED_ORIGIN), else null. */
export function corsHeaders(request: Request, allowedOrigin: string | undefined): Record<string, string> | null {
  const origin = request.headers.get("Origin");
  if (!allowedOrigin || origin !== allowedOrigin) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    Vary: "Origin",
  };
}

/** The JSON body of a request, or null when it isn't a JSON object. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null);
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

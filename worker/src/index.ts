// The Worker behind /api/*.

export interface Env {
  DB: D1Database;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      const row = await env.DB.prepare(
        "SELECT count(*) AS users FROM users",
      ).first<{ users: number }>();
      return Response.json({ ok: true, users: row?.users });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;

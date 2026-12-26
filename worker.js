function isAuthorized(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const auth = request.headers.get("Authorization") || "";
  const headerToken = request.headers.get("X-Admin-Token") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  return bearer === env.ADMIN_TOKEN || headerToken === env.ADMIN_TOKEN;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const db = env.DB || env.bug_reports_db;

    if (url.pathname === "/api/reports" && request.method === "POST") {
      try {
        const body = await request.json();
        const title = (body.title || "").trim();
        const category = (body.category || "").trim();
        const severity = (body.severity || "").trim();
        const platform = (body.platform || "").trim();
        const description = (body.description || "").trim();
        const steps = (body.steps || "").trim();
        const contactEmail = (body.contact_email || "").trim();

        if (!title || !category || !severity || !platform || !description) {
          return Response.json(
            { error: "Please fill in all required fields." },
            { status: 400 }
          );
        }

        await db
          .prepare(
            `INSERT INTO bug_reports (title, category, severity, platform, description, steps, contact_email)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(title, category, severity, platform, description, steps, contactEmail)
          .run();

        return Response.json({ success: true }, { status: 201 });
      } catch {
        return Response.json({ error: "Failed to save report." }, { status: 500 });
      }
    }

    if (url.pathname === "/api/reports" && request.method === "GET") {
      if (!isAuthorized(request, env)) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const status = url.searchParams.get("status");
      const severity = url.searchParams.get("severity");
      const clauses = [];
      const params = [];

      if (status && status !== "ALL") {
        clauses.push("status = ?");
        params.push(status);
      }
      if (severity && severity !== "ALL") {
        clauses.push("severity = ?");
        params.push(severity);
      }

      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const stmt = db.prepare(
        `SELECT id, title, category, severity, platform, description, steps, contact_email, status, created_at
         FROM bug_reports
         ${where}
         ORDER BY created_at DESC, id DESC`
      );

      const { results } = params.length ? await stmt.bind(...params).all() : await stmt.all();
      return Response.json(results);
    }

    const idMatch = url.pathname.match(/^\/api\/reports\/(\d+)$/);
    if (idMatch) {
      if (!isAuthorized(request, env)) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      const id = Number(idMatch[1]);

      if (request.method === "PATCH") {
        const body = await request.json();
        const allowed = ["Open", "In Progress", "Resolved", "Dismissed"];
        if (!allowed.includes(body.status)) {
          return Response.json({ error: "Invalid status." }, { status: 400 });
        }
        await db
          .prepare("UPDATE bug_reports SET status = ? WHERE id = ?")
          .bind(body.status, id)
          .run();
        return Response.json({ success: true });
      }

      if (request.method === "DELETE") {
        await db.prepare("DELETE FROM bug_reports WHERE id = ?").bind(id).run();
        return Response.json({ success: true });
      }
    }

    return env.ASSETS.fetch(request);
  },
};
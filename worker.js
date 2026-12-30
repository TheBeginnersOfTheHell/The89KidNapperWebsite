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

    // --- Wishlist: Save email to D1 ---
    if (url.pathname === "/api/subscribe" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const email = String(body.email || "").trim().toLowerCase();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return Response.json({ error: "Enter a valid email address." }, { status: 400 });
      }

      try {
        await db.prepare("INSERT INTO subscribers (email) VALUES (?)")
          .bind(email)
          .run();
        return Response.json({ ok: true, message: "You're on the list!" }, { status: 201 });
      } catch (e) {
        if (String(e).includes("UNIQUE")) {
          return Response.json({ ok: true, message: "You're already subscribed." });
        }
        return Response.json({ error: "Database error." }, { status: 500 });
      }
    }

    // --- Admin: View all subscribers ---
    if (url.pathname === "/api/subscribers" && request.method === "GET") {
      if (!isAuthorized(request, env)) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const { results } = await db.prepare(
        "SELECT id, email, created_at FROM subscribers ORDER BY created_at DESC, id DESC"
      ).all();
      return Response.json(results);
    }

    // --- Bug Reports: Submit ---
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

    // --- Admin: List bug reports ---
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

    // --- Admin: Update or delete bug report ---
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
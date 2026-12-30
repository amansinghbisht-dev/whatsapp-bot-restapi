import express from "express";
import { sql } from "./db.js";

const dashboardRouter = express.Router();

export function extractAuthToken(req) {
  const authHeader = String(req.headers.authorization || "");
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return String(req.headers["x-dashboard-token"] || "").trim();
}

export function requireDashboardAuth(req, res, next) {
  const expected = (process.env.DASHBOARD_TOKEN || "").trim();
  if (!expected) return next();

  const provided = extractAuthToken(req);
  if (provided && provided === expected) return next();

  return res.status(401).json({ ok: false, error: "Unauthorized: invalid dashboard token" });
}

dashboardRouter.get("/auth-status", (req, res) => {
  const expected = (process.env.DASHBOARD_TOKEN || "").trim();
  const provided = extractAuthToken(req);
  return res.json({
    ok: true,
    authRequired: Boolean(expected),
    authenticated: !expected || provided === expected,
  });
});

dashboardRouter.use(requireDashboardAuth);

dashboardRouter.get("/overview", async (req, res) => {
  try {
    const [counts] = await sql`
      SELECT
        (SELECT COUNT(*)::int FROM messages) AS messages,
        (SELECT COUNT(*)::int FROM memories WHERE status = 'active') AS memories,
        (SELECT COUNT(*)::int FROM entities) AS entities,
        (SELECT COUNT(*)::int FROM reminders WHERE status = 'pending') AS reminders_pending,
        (SELECT COUNT(*)::int FROM bot_mind WHERE active = TRUE) AS bot_mind_active
    `;

    const storyRows = await sql`
      SELECT story, updated_at FROM core_story WHERE id = 1
    `;

    const recentMessages = await sql`
      SELECT id, phone, role, content, created_at
      FROM messages
      ORDER BY id DESC
      LIMIT 30
    `;

    return res.json({
      ok: true,
      counts: counts || {},
      coreStory: storyRows[0]?.story || "",
      coreStoryUpdatedAt: storyRows[0]?.updated_at || null,
      recentMessages: recentMessages.reverse(),
    });
  } catch (err) {
    console.error("Dashboard /overview error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.get("/memories", async (req, res) => {
  try {
    const status = String(req.query.status || "active");
    const q = String(req.query.q || "").trim();

    const rows = q
      ? await sql`
          SELECT id, scope, gist, detail, tags, importance, pinned, status, happened_on, created_at
          FROM memories
          WHERE (${status} = 'all' OR status = ${status})
            AND (
              to_tsvector('simple', gist || ' ' || detail) @@ plainto_tsquery('simple', ${q})
              OR gist % ${q}
              OR scope ILIKE ${"%" + q + "%"}
            )
          ORDER BY pinned DESC, importance DESC, created_at DESC
          LIMIT 60
        `
      : await sql`
          SELECT id, scope, gist, detail, tags, importance, pinned, status, happened_on, created_at
          FROM memories
          WHERE (${status} = 'all' OR status = ${status})
          ORDER BY pinned DESC, importance DESC, created_at DESC
          LIMIT 60
        `;

    return res.json({ ok: true, items: rows });
  } catch (err) {
    console.error("Dashboard /memories error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.patch("/memories/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid memory id" });
    }

    const { status, pinned } = req.body || {};
    const validStatuses = new Set(["active", "resolved", "superseded", "archived"]);
    const nextStatus = validStatuses.has(status) ? status : null;
    const nextPinned = typeof pinned === "boolean" ? pinned : null;

    const rows = await sql`
      UPDATE memories
      SET status = COALESCE(${nextStatus}, status),
          pinned = COALESCE(${nextPinned}, pinned),
          updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, status, pinned
    `;

    if (rows.length === 0) {
      return res.status(404).json({ ok: false, error: "Memory not found" });
    }
    return res.json({ ok: true, item: rows[0] });
  } catch (err) {
    console.error("Dashboard PATCH /memories/:id error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.get("/entities", async (req, res) => {
  try {
    const rows = await sql`
      SELECT
        e.id,
        e.name,
        e.type,
        e.aliases,
        e.gist,
        e.updated_at,
        COUNT(m.id) FILTER (WHERE m.status = 'active')::int AS active_memories
      FROM entities e
      LEFT JOIN memories m ON m.entity_id = e.id
      GROUP BY e.id
      ORDER BY active_memories DESC, e.updated_at DESC
      LIMIT 60
    `;
    return res.json({ ok: true, items: rows });
  } catch (err) {
    console.error("Dashboard /entities error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.get("/reminders", async (req, res) => {
  try {
    const status = String(req.query.status || "pending");
    const rows = await sql`
      SELECT id, phone, title, due_at, importance, sent_stages, status, created_at
      FROM reminders
      WHERE (${status} = 'all' OR status = ${status})
      ORDER BY
        CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
        due_at ASC
      LIMIT 60
    `;
    return res.json({ ok: true, items: rows });
  } catch (err) {
    console.error("Dashboard /reminders error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.post("/reminders", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const dueAtRaw = String(req.body?.due_at || "").trim();
    const importance = Math.max(1, Math.min(5, Math.round(Number(req.body?.importance) || 3)));
    const phone = String(req.body?.phone || process.env.PHONE_NUMBER || "").trim();

    if (!title || !dueAtRaw) {
      return res.status(400).json({ ok: false, error: "Title and due_at are required" });
    }
    const parsed = new Date(dueAtRaw);
    if (Number.isNaN(parsed.getTime())) {
      return res.status(400).json({ ok: false, error: "Invalid due_at date" });
    }
    if (!phone) {
      return res.status(400).json({ ok: false, error: "PHONE_NUMBER is not configured" });
    }

    const rows = await sql`
      INSERT INTO reminders (phone, title, due_at, importance)
      VALUES (${phone}, ${title}, ${parsed.toISOString()}, ${importance})
      RETURNING id, phone, title, due_at, importance, sent_stages, status, created_at
    `;
    return res.status(201).json({ ok: true, item: rows[0] });
  } catch (err) {
    console.error("Dashboard POST /reminders error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.patch("/reminders/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body?.status || "");
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid reminder id" });
    }
    if (!["pending", "done", "cancelled"].includes(status)) {
      return res.status(400).json({ ok: false, error: "Invalid reminder status" });
    }

    const rows = await sql`
      UPDATE reminders
      SET status = ${status}, updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, status
    `;
    if (rows.length === 0) {
      return res.status(404).json({ ok: false, error: "Reminder not found" });
    }
    return res.json({ ok: true, item: rows[0] });
  } catch (err) {
    console.error("Dashboard PATCH /reminders/:id error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.get("/mind", async (req, res) => {
  try {
    const rows = await sql`
      SELECT id, kind, note, reason, active, created_at
      FROM bot_mind
      ORDER BY active DESC, created_at DESC
      LIMIT 60
    `;
    return res.json({ ok: true, items: rows });
  } catch (err) {
    console.error("Dashboard /mind error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

dashboardRouter.patch("/mind/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const active = req.body?.active;
    if (!Number.isInteger(id) || id <= 0 || typeof active !== "boolean") {
      return res.status(400).json({ ok: false, error: "Invalid id or active flag" });
    }

    const rows = await sql`
      UPDATE bot_mind
      SET active = ${active}
      WHERE id = ${id}
      RETURNING id, active
    `;
    if (rows.length === 0) {
      return res.status(404).json({ ok: false, error: "Rule not found" });
    }
    return res.json({ ok: true, item: rows[0] });
  } catch (err) {
    console.error("Dashboard PATCH /mind/:id error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default dashboardRouter;

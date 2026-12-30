import { sql } from "./db.js";
import { runDigest, runReflect } from "./maintenance.js";

/**
 * Handle zero-token manual audit commands (/who, /find, /mem, /story, /mind, /forget).
 * Returns a reply string if text is a known command, or null for normal chat messages.
 */
export async function handleCommand(text, phone) {
  const trimmed = text?.trim() || "";
  if (!trimmed.startsWith("/")) return null;

  const [rawCmd, ...rest] = trimmed.split(/\s+/);
  const cmd = rawCmd.toLowerCase();
  const arg = rest.join(" ").trim();

  if (cmd === "/who") return cmdWho(arg);
  if (cmd === "/find") return cmdFind(arg);
  if (cmd === "/mem") return cmdMem();
  if (cmd === "/story") return cmdStory();
  if (cmd === "/mind") return cmdMind();
  if (cmd === "/forget") return cmdForget(arg);
  if (cmd === "/reminders") return cmdReminders(phone);
  if (cmd === "/done") return cmdDoneReminder(arg, phone);
  if (cmd === "/digest") return runDigest(phone);
  if (cmd === "/reflect") return runReflect(phone);

  return null;
}

async function cmdWho(name) {
  if (!name) return "usage: /who <name>";

  const entities = await sql`
    SELECT id, name, type, aliases, gist
    FROM entities
    WHERE LOWER(name) = LOWER(${name})
       OR EXISTS (
         SELECT 1 FROM unnest(aliases) AS a WHERE LOWER(a) = LOWER(${name})
       )
       OR name % ${name}
    ORDER BY similarity(name, ${name}) DESC
    LIMIT 3
  `;

  if (entities.length === 0) {
    return `no entity found for "${name}".`;
  }

  const entityIds = entities.map((e) => e.id);
  const linkedMems = await sql`
    SELECT id, scope, gist
    FROM memories
    WHERE entity_id = ANY(${entityIds}) AND status = 'active'
    ORDER BY pinned DESC, importance DESC, created_at DESC
    LIMIT 5
  `;

  const lines = entities.map((e) => {
    const aliasText = e.aliases?.length ? ` [${e.aliases.join(", ")}]` : "";
    return `#${e.id} ${e.name} (${e.type})${aliasText}: ${e.gist || "no gist"}`;
  });

  if (linkedMems.length > 0) {
    lines.push("memories:");
    for (const m of linkedMems) {
      lines.push(`- #${m.id} [${m.scope}] ${m.gist}`);
    }
  }
  return lines.join("\n");
}

async function cmdFind(query) {
  if (!query) return "usage: /find <word or YYYY-MM-DD>";

  const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(query);
  const mems = isIsoDate
    ? await sql`
        SELECT id, scope, gist, happened_on
        FROM memories
        WHERE status = 'active'
          AND (happened_on = ${query}::date
               OR (created_at AT TIME ZONE 'Asia/Kolkata')::date = ${query}::date)
        ORDER BY created_at DESC
        LIMIT 5
      `
    : await sql`
        SELECT id, scope, gist, happened_on
        FROM memories
        WHERE status = 'active'
          AND (
            to_tsvector('simple', gist || ' ' || detail) @@ plainto_tsquery('simple', ${query})
            OR gist % ${query}
          )
        ORDER BY pinned DESC, importance DESC, created_at DESC
        LIMIT 5
      `;

  const msgs = isIsoDate
    ? await sql`
        SELECT id, role, content
        FROM messages
        WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = ${query}::date
        ORDER BY id DESC
        LIMIT 3
      `
    : await sql`
        SELECT id, role, content
        FROM messages
        WHERE to_tsvector('simple', content) @@ plainto_tsquery('simple', ${query})
        ORDER BY id DESC
        LIMIT 3
      `;

  if (mems.length === 0 && msgs.length === 0) {
    return `nothing found for "${query}".`;
  }

  const lines = [];
  if (mems.length > 0) {
    lines.push("memories:");
    for (const m of mems) {
      lines.push(`- #${m.id} [${m.scope}] ${m.gist}`);
    }
  }
  if (msgs.length > 0) {
    lines.push("messages:");
    for (const msg of msgs) {
      const snippet = msg.content.slice(0, 80).replace(/\s+/g, " ");
      lines.push(`- #${msg.id} (${msg.role}): ${snippet}`);
    }
  }
  return lines.join("\n");
}

async function cmdMem() {
  const rows = await sql`
    SELECT id, scope, gist, importance, pinned
    FROM memories
    WHERE status = 'active'
    ORDER BY pinned DESC, importance DESC, created_at DESC
    LIMIT 10
  `;

  if (rows.length === 0) return "no active memories yet.";

  return rows
    .map(
      (m) =>
        `#${m.id}${m.pinned ? "*" : ""} [${m.scope}|${m.importance}] ${m.gist}`,
    )
    .join("\n");
}

async function cmdStory() {
  const rows = await sql`SELECT story, updated_at FROM core_story WHERE id = 1`;
  const story = rows[0]?.story?.trim();
  return (
    story || "core_story is empty right now (run /digest later to build it)."
  );
}

async function cmdMind() {
  const rows = await sql`
    SELECT id, kind, note
    FROM bot_mind
    WHERE active = TRUE
    ORDER BY created_at DESC
    LIMIT 10
  `;

  if (rows.length === 0) return "bot_mind has no active notes yet.";

  return rows.map((r) => `#${r.id} [${r.kind}] ${r.note}`).join("\n");
}

async function cmdForget(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return "usage: /forget <memory_id>";
  }

  const rows = await sql`
    UPDATE memories
    SET status = 'archived', updated_at = NOW()
    WHERE id = ${id} AND status <> 'archived'
    RETURNING id, gist
  `;

  if (rows.length === 0) {
    return `memory #${id} not found or already archived.`;
  }
  return `archived #${rows[0].id}: ${rows[0].gist}`;
}

async function cmdReminders(phone) {
  const rows = await sql`
    SELECT id, title, due_at, importance, sent_stages
    FROM reminders
    WHERE phone = ${String(phone)} AND status = 'pending'
    ORDER BY due_at ASC
    LIMIT 10
  `;

  if (rows.length === 0) return "no pending reminders.";

  return rows
    .map((r) => {
      const due = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "short",
        timeStyle: "short",
        hour12: true,
      }).format(new Date(r.due_at));
      const stages = r.sent_stages?.length ? ` [${r.sent_stages.join(",")}]` : "";
      return `#${r.id} (${due} IST | P${r.importance})${stages} ${r.title}`;
    })
    .join("\n");
}

async function cmdDoneReminder(rawId, phone) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return "usage: /done <reminder_id>";
  }

  const rows = await sql`
    UPDATE reminders
    SET status = 'done', updated_at = NOW()
    WHERE id = ${id} AND phone = ${String(phone)} AND status = 'pending'
    RETURNING id, title
  `;

  if (rows.length === 0) {
    return `pending reminder #${id} not found.`;
  }
  return `marked reminder #${rows[0].id} done: ${rows[0].title}`;
}

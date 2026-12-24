import { sql } from "./db.js";

function safeParseJson(raw) {
  if (!raw || typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function cleanDate(str) {
  return typeof str === "string" && /^\d{4}-\d{2}-\d{2}$/.test(str.trim())
    ? str.trim()
    : null;
}

function clampImportance(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 3;
  return Math.max(1, Math.min(5, Math.round(num)));
}

async function upsertEntity(name, type) {
  const cleanName = (name || "").trim();
  if (!cleanName) return null;
  const cleanType = (type || "topic").trim().toLowerCase();

  const rows = await sql`
    INSERT INTO entities (name, type)
    VALUES (${cleanName}, ${cleanType})
    ON CONFLICT (name, type)
    DO UPDATE SET updated_at = NOW()
    RETURNING id
  `;
  return rows[0]?.id ?? null;
}

async function insertMemory(op, entityId) {
  const data = safeParseJson(op.data_json);
  const tags = Array.isArray(op.tags) ? op.tags.map(String) : [];
  const rows = await sql`
    INSERT INTO memories (
      scope, gist, detail, data, tags, importance, pinned, happened_on, entity_id
    )
    VALUES (
      ${(op.scope || "general").trim()},
      ${op.gist.trim()},
      ${(op.detail || "").trim()},
      ${JSON.stringify(data)}::jsonb,
      ${tags},
      ${clampImportance(op.importance)},
      ${Boolean(op.pinned)},
      ${cleanDate(op.happened_on)},
      ${entityId}
    )
    RETURNING id
  `;
  return rows[0]?.id ?? null;
}

async function applyMemoryOp(op) {
  const gist = (op?.gist || "").trim();
  if (!gist) return;

  const entityId = await upsertEntity(op.entity_name, op.entity_type);

  if (op.action === "resolve") {
    await sql`
      UPDATE memories
      SET status = 'resolved', updated_at = NOW()
      WHERE status = 'active'
        AND (LOWER(gist) = LOWER(${gist}) OR gist % ${gist})
    `;
    return;
  }

  if (op.action === "supersede") {
    const newId = await insertMemory(op, entityId);
    const oldGist = (op.supersedes_gist || "").trim();
    if (newId && oldGist) {
      await sql`
        UPDATE memories
        SET status = 'superseded', superseded_by = ${newId}, updated_at = NOW()
        WHERE id <> ${newId}
          AND status = 'active'
          AND (LOWER(gist) = LOWER(${oldGist}) OR gist % ${oldGist})
      `;
    }
    return;
  }

  // Default: upsert (match exact gist or near-similar active memory for the same entity)
  const existing = await sql`
    SELECT id FROM memories
    WHERE status = 'active'
      AND (
        LOWER(gist) = LOWER(${gist})
        OR (${entityId}::bigint IS NOT NULL AND entity_id = ${entityId} AND similarity(gist, ${gist}) > 0.45)
      )
    ORDER BY (LOWER(gist) = LOWER(${gist})) DESC, similarity(gist, ${gist}) DESC
    LIMIT 1
  `;

  if (existing[0]) {
    const data = safeParseJson(op.data_json);
    const tags = Array.isArray(op.tags) ? op.tags.map(String) : [];
    await sql`
      UPDATE memories
      SET gist = ${gist},
          detail = COALESCE(NULLIF(${(op.detail || "").trim()}, ''), detail),
          data = data || ${JSON.stringify(data)}::jsonb,
          tags = CASE WHEN cardinality(${tags}::text[]) > 0 THEN ${tags} ELSE tags END,
          importance = ${clampImportance(op.importance)},
          pinned = ${Boolean(op.pinned)} OR pinned,
          entity_id = COALESCE(${entityId}, entity_id),
          updated_at = NOW()
      WHERE id = ${existing[0].id}
    `;
    return;
  }

  await insertMemory(op, entityId);
}

/**
 * Persist memory_ops and self_notes returned by the AI turn into Neon Postgres.
 */
export async function applyTurnEffects({ memory_ops = [], self_notes = [] } = {}) {
  for (const op of memory_ops) {
    await applyMemoryOp(op);
  }

  for (const note of self_notes) {
    const text = (note?.note || "").trim();
    if (!text) continue;
    await sql`
      INSERT INTO bot_mind (kind, note, reason)
      VALUES (${note.kind || "lesson"}, ${text}, ${(note.reason || "").trim()})
    `;
  }
}

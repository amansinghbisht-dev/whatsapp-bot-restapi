import { Groq } from "groq-sdk";
import "dotenv/config";
import { sql } from "./db.js";

const groq = new Groq();
const MAINTENANCE_MODEL = process.env.MAINTENANCE_MODEL || "openai/gpt-oss-120b";

const DIGEST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["episode_title", "episode_summary", "entity_names", "updated_core_story"],
  properties: {
    episode_title: { type: "string" },
    episode_summary: { type: "string" },
    entity_names: { type: "array", items: { type: "string" } },
    updated_core_story: { type: "string" },
  },
};

const REFLECT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["deactivate_ids", "new_notes"],
  properties: {
    deactivate_ids: { type: "array", items: { type: "integer" } },
    new_notes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "note", "reason"],
        properties: {
          kind: { type: "string", enum: ["lesson", "mistake", "win", "playbook", "voice"] },
          note: { type: "string" },
          reason: { type: "string" },
        },
      },
    },
  },
};

async function callMaintenance(schemaName, schema, systemPrompt, userPrompt) {
  const completion = await groq.chat.completions.create({
    model: MAINTENANCE_MODEL,
    reasoning_effort: "low",
    temperature: 0.3,
    max_completion_tokens: 1024,
    stream: false,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: schemaName, strict: true, schema },
    },
  });
  return JSON.parse(completion?.choices?.[0]?.message?.content || "{}");
}

function formatChatLines(rows) {
  return rows
    .map((m) => {
      const ist = new Date(m.created_at).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "short",
        timeStyle: "short",
      });
      return `[${ist}] ${m.role}: ${m.content.replace(/\s+/g, " ").slice(0, 220)}`;
    })
    .join("\n");
}

/**
 * Compress unsummarized messages into an episode and refresh compact core_story.
 */
export async function runDigest(phone) {
  const storyRows = await sql`SELECT story, last_msg_id FROM core_story WHERE id = 1`;
  const prevStory = storyRows[0]?.story || "";
  const lastMsgId = storyRows[0]?.last_msg_id ?? 0;

  const msgs = await sql`
    SELECT id, role, content, created_at
    FROM messages
    WHERE phone = ${String(phone)} AND id > ${lastMsgId}
    ORDER BY id ASC
    LIMIT 40
  `;

  if (msgs.length < 4) {
    return `nothing new to digest yet (${msgs.length} new messages).`;
  }

  const result = await callMaintenance(
    "digest_job",
    DIGEST_SCHEMA,
    [
      "You compress WhatsApp chat logs into durable memory.",
      "1) episode_title: 3-6 words.",
      "2) episode_summary: dense ~40-70 token dated summary of what happened.",
      "3) entity_names: key people/projects/places mentioned.",
      "4) updated_core_story: merge previous core_story with new info into ONE compact ~250-350 token shared-history digest.",
    ].join("\n"),
    `Previous core_story:\n${prevStory || "(empty)"}\n\nNew messages:\n${formatChatLines(msgs)}`,
  );

  const first = msgs[0];
  const last = msgs[msgs.length - 1];
  const entities = Array.isArray(result.entity_names) ? result.entity_names.map(String) : [];

  await sql`
    INSERT INTO episodes (
      title, summary, entity_names, start_msg_id, end_msg_id, started_at, ended_at
    )
    VALUES (
      ${(result.episode_title || "").trim()},
      ${(result.episode_summary || "").trim()},
      ${entities},
      ${first.id},
      ${last.id},
      ${first.created_at},
      ${last.created_at}
    )
  `;

  await sql`
    INSERT INTO core_story (id, story, last_msg_id, updated_at)
    VALUES (1, ${(result.updated_core_story || prevStory).trim()}, ${last.id}, NOW())
    ON CONFLICT (id) DO UPDATE
    SET story = EXCLUDED.story,
        last_msg_id = EXCLUDED.last_msg_id,
        updated_at = NOW()
  `;

  return `digested ${msgs.length} messages into episode: "${result.episode_title}"`;
}

/**
 * Review recent replies and bot_mind notes, merge/deactivate stale rules, and add lessons.
 */
export async function runReflect(phone) {
  const [recentDesc, activeMind] = await Promise.all([
    sql`
      SELECT id, role, content, created_at
      FROM messages
      WHERE phone = ${String(phone)}
      ORDER BY id DESC
      LIMIT 20
    `,
    sql`
      SELECT id, kind, note, reason
      FROM bot_mind
      WHERE active = TRUE
      ORDER BY created_at DESC
    `,
  ]);

  const recentMsgs = [...recentDesc].reverse();
  if (recentMsgs.length < 4 && activeMind.length === 0) {
    return "not enough chat history to reflect on yet.";
  }

  const mindText = activeMind.length
    ? activeMind.map((r) => `#${r.id} [${r.kind}] ${r.note} (${r.reason})`).join("\n")
    : "(none)";

  const result = await callMaintenance(
    "reflect_job",
    REFLECT_SCHEMA,
    [
      "You audit a WhatsApp AI assistant's behavior.",
      "Goal: keep replies natural, concise, honest, and helpful. Never encourage flattery, fake excuses, or bullet walls.",
      "Return deactivate_ids (IDs of duplicate/outdated/weak bot_mind notes to turn off) and up to 2 crisp new_notes.",
    ].join("\n"),
    `Active bot_mind rules:\n${mindText}\n\nRecent chat:\n${formatChatLines(recentMsgs)}`,
  );

  const toDeactivate = (result.deactivate_ids || []).filter((id) => Number.isInteger(id));
  if (toDeactivate.length > 0) {
    await sql`
      UPDATE bot_mind
      SET active = FALSE
      WHERE id = ANY(${toDeactivate})
    `;
  }

  const newNotes = (result.new_notes || []).slice(0, 2);
  for (const n of newNotes) {
    if (!n?.note?.trim()) continue;
    await sql`
      INSERT INTO bot_mind (kind, note, reason)
      VALUES (${n.kind || "lesson"}, ${n.note.trim()}, ${(n.reason || "").trim()})
    `;
  }

  return `reflect done: deactivated ${toDeactivate.length}, added ${newNotes.length} notes.`;
}

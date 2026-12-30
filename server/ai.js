import { Groq } from "groq-sdk";
import "dotenv/config";

const groq = new Groq();

const CHAT_MODEL = process.env.CHAT_MODEL || "qwen/qwen3.8-27b";
const MAINTENANCE_MODEL = process.env.MAINTENANCE_MODEL || "openai/gpt-oss-120b";

const TURN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "memory_ops", "reminder_ops", "self_notes"],
  properties: {
    reply: { type: "string" },
    memory_ops: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "action",
          "scope",
          "gist",
          "detail",
          "data_json",
          "tags",
          "importance",
          "pinned",
          "happened_on",
          "entity_name",
          "entity_type",
          "supersedes_gist",
        ],
        properties: {
          action: { type: "string", enum: ["upsert", "resolve", "supersede"] },
          scope: { type: "string" },
          gist: { type: "string" },
          detail: { type: "string" },
          data_json: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          importance: { type: "integer" },
          pinned: { type: "boolean" },
          happened_on: { type: "string" },
          entity_name: { type: "string" },
          entity_type: { type: "string" },
          supersedes_gist: { type: "string" },
        },
      },
    },
    reminder_ops: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["action", "title", "due_at_iso", "importance"],
        properties: {
          action: { type: "string", enum: ["create", "complete", "cancel"] },
          title: { type: "string" },
          due_at_iso: { type: "string" },
          importance: { type: "integer" },
        },
      },
    },
    self_notes: {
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

function stripThinking(text) {
  return (text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function getIstTimestamp(now = new Date()) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
  }).format(now);
}

function buildSystemPrompt(context = {}) {
  const { coreStory = "", botMind = [], recalledLines = [], gapHours = null, now } = context;
  const gapLine = gapHours !== null ? `${gapHours}h since last msg` : "first chat";

  const sections = [
    `You are Alice, a calm, capable, and approachable personal assistant for Aman on WhatsApp. Current time (IST): ${getIstTimestamp(now)} (${gapLine}).`,
    `Language & Tone: Understand English, Hindi, and Hinglish seamlessly, but ALWAYS reply in clear, natural English. Keep the tone polite, slightly casual, and human—helpful and concise like a sharp colleague texting on WhatsApp, never stiff or robotic. No flirting, slang, emojis, or pet names. Avoid markdown formatting, bullet lists, or backticks.`,
    `Multi-Bubble Pacing: Write like real WhatsApp messages—split 2-3 short thoughts across newlines (\\n) when it feels natural (e.g. direct answer on line 1, quick follow-up or detail on line 2). Keep single-line replies for simple acknowledgments. Maintain a calm, helpful tone late at night (00:00-04:00 IST) with no unsolicited check-ins.`,
    `Capabilities & Honesty: You handle text messages only—if sent a voice note or unsupported media, politely let Aman know and ask for text. Confirm reminders clearly with the task and exact IST time. Never fabricate facts or completed actions; if unclear, ask one focused question.`,
    `Memory & Reminder JSON { reply, memory_ops, reminder_ops, self_notes }: Emit memory_ops ONLY for NEW facts, tasks, or when updating/rescheduling a recalled task (use action "supersede" with supersedes_gist = old gist). Emit reminder_ops ONLY when scheduling a timed reminder (action "create" with due_at_iso in ISO-8601 +05:30 IST, e.g. 2026-12-27T09:00:00+05:30) or completing/cancelling one (due_at_iso ""). Never on filler or pure questions. Use "" for empty strings, "{}" for data_json.`,
  ];

  if (coreStory) sections.push(`Shared story: ${coreStory}`);
  if (botMind.length) sections.push(`Self-notes:\n${botMind.join("\n")}`);
  if (recalledLines.length) sections.push(`Recalled context:\n${recalledLines.join("\n")}`);

  return sections.join("\n\n");
}

function buildMessages(text, context = {}) {
  const history = (context.recentMessages || [])
    .slice(-8)
    .map((m) => ({ role: m.role, content: stripThinking(m.content) }));

  const last = history[history.length - 1];
  const needsCurrentTurn = !last || last.role !== "user" || last.content !== text;
  if (needsCurrentTurn) {
    history.push({ role: "user", content: text });
  }

  return [{ role: "system", content: buildSystemPrompt(context) }, ...history];
}

async function callModel(model, messages, isPrimary) {
  const base = {
    model,
    messages,
    stream: false,
    max_completion_tokens: 1024,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "assistant_turn",
        strict: true,
        schema: TURN_SCHEMA,
      },
    },
  };

  if (isPrimary) {
    return groq.chat.completions
      .create({
        ...base,
        reasoning_effort: "none",
        temperature: 0.55,
        top_p: 0.9,
        presence_penalty: 0.25,
      })
      .withResponse();
  }

  return groq.chat.completions
    .create({
      ...base,
      reasoning_effort: "low",
      temperature: 0.35,
    })
    .withResponse();
}

function parseTurnResponse(rawContent) {
  const cleaned = stripThinking(rawContent);
  try {
    const parsed = JSON.parse(cleaned);
    return {
      reply: stripThinking(parsed.reply) || "hmm, something glitched—say that again?",
      memory_ops: Array.isArray(parsed.memory_ops) ? parsed.memory_ops : [],
      reminder_ops: Array.isArray(parsed.reminder_ops) ? parsed.reminder_ops : [],
      self_notes: Array.isArray(parsed.self_notes) ? parsed.self_notes : [],
    };
  } catch {
    return {
      reply: cleaned || "hmm, something glitched—say that again?",
      memory_ops: [],
      reminder_ops: [],
      self_notes: [],
    };
  }
}

/**
 * Generate a structured reply + memory operations from Groq (with 429 fallback).
 * Accepts either a plain string (legacy) or { text, context }.
 */
export async function getAiReply(input) {
  const text = typeof input === "string" ? input : input?.text || "";
  const context = typeof input === "object" && input !== null ? input.context || {} : {};
  const includeMeta = Boolean(input?.includeMeta);
  const messages = buildMessages(text, context);

  let resp;
  let modelUsed = CHAT_MODEL;
  try {
    resp = await callModel(CHAT_MODEL, messages, true);
  } catch (err) {
    if (err?.status === 429) {
      console.warn(`429 on ${CHAT_MODEL}, falling back to ${MAINTENANCE_MODEL}`);
      modelUsed = MAINTENANCE_MODEL;
      resp = await callModel(MAINTENANCE_MODEL, messages, false);
    } else {
      throw err;
    }
  }

  const parsed = parseTurnResponse(resp?.data?.choices?.[0]?.message?.content);
  if (!includeMeta) return parsed;

  const headers = resp?.response?.headers;
  return {
    ...parsed,
    meta: {
      model: modelUsed,
      usage: resp?.data?.usage || {},
      remainingRequests: headers?.get?.("x-ratelimit-remaining-requests") ?? null,
      remainingTokens: headers?.get?.("x-ratelimit-remaining-tokens") ?? null,
    },
  };
}

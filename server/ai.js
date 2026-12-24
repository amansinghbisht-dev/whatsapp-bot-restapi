import { Groq } from "groq-sdk";
import "dotenv/config";

const groq = new Groq();

const CHAT_MODEL = process.env.CHAT_MODEL || "qwen/qwen3.8-27b";
const MAINTENANCE_MODEL = process.env.MAINTENANCE_MODEL || "openai/gpt-oss-120b";

const TURN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "memory_ops", "self_notes"],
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

function getIstTimestamp() {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
  }).format(new Date());
}

function buildSystemPrompt(context = {}) {
  const { coreStory = "", botMind = [], recalledLines = [], gapHours = null } = context;
  const gapLine = gapHours !== null ? `${gapHours}h since last msg` : "first chat";

  const sections = [
    `You are Aman's personal WhatsApp AI buddy. Time (IST): ${getIstTimestamp()} (${gapLine}).`,
    `Style: text like a close friend on WhatsApp, not an AI assistant. Match Aman's English or casual tu/tera Hinglish ('arre yaar', 'bhai')—never stiff Hindi or weird words. Use 1-2 short lowercase lines (separate thoughts with \\n, max 3 bubbles). React, joke, or drop a quick thought—do NOT end every reply with a question, and never echo or repeat back what Aman just said. Never use bullet walls, em dashes, corporate filler, or fake excuses for missing tools.`,
    `Honesty: never flatter blindly or invent facts. Treat recalled context as natural background knowing—never recite "according to my memory" awkwardly.`,
    `Memory rules: return JSON { reply, memory_ops, self_notes }. Only emit memory_ops when Aman shares NEW durable facts, tasks, or updates (never on filler like "hmm"/"ok" or pure questions). Use "" for empty strings, "{}" for empty data_json. When new info updates/replaces a recalled/recent fact, use action "supersede" with supersedes_gist set to the old gist. Only add self_notes for real behavioral lessons.`,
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
    return groq.chat.completions.create({
      ...base,
      reasoning_effort: "none",
      temperature: 0.7,
      top_p: 0.8,
      presence_penalty: 1.5,
    });
  }

  return groq.chat.completions.create({
    ...base,
    reasoning_effort: "low",
    temperature: 0.7,
  });
}

function parseTurnResponse(rawContent) {
  const cleaned = stripThinking(rawContent);
  try {
    const parsed = JSON.parse(cleaned);
    return {
      reply: stripThinking(parsed.reply) || "hmm, something glitched—say that again?",
      memory_ops: Array.isArray(parsed.memory_ops) ? parsed.memory_ops : [],
      self_notes: Array.isArray(parsed.self_notes) ? parsed.self_notes : [],
    };
  } catch {
    return {
      reply: cleaned || "hmm, something glitched—say that again?",
      memory_ops: [],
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
  const messages = buildMessages(text, context);

  try {
    const completion = await callModel(CHAT_MODEL, messages, true);
    return parseTurnResponse(completion?.choices?.[0]?.message?.content);
  } catch (err) {
    if (err?.status === 429) {
      console.warn(`429 on ${CHAT_MODEL}, falling back to ${MAINTENANCE_MODEL}`);
      const fallback = await callModel(MAINTENANCE_MODEL, messages, false);
      return parseTurnResponse(fallback?.choices?.[0]?.message?.content);
    }
    throw err;
  }
}

import { sql } from "./db.js";

const NOISE_WORDS = new Set([
  "hi", "hii", "hiii", "hey", "hello", "yo", "bro", "bhai",
  "ok", "okay", "k", "kk", "yup", "yep", "haan", "ha", "no", "nah",
  "lol", "lmao", "hmm", "hmmm", "acha", "accha", "achha",
  "thik", "thik hai", "theek", "theek hai", "nice", "cool",
  "thanks", "thank you", "thx", "ty", "bye", "gm", "gn",
]);

const WEEKDAYS = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Return true if the message is pure filler/emoji and should skip topic search.
 */
export function isNoiseMessage(text) {
  const cleaned = (text || "")
    .toLowerCase()
    .trim()
    .replace(/[!?.…,~]+$/g, "")
    .trim();

  if (!cleaned) return true;
  if (!/[\p{L}\p{N}]/u.test(cleaned)) return true; // emojis / punctuation only
  return NOISE_WORDS.has(cleaned);
}

function getIstTodayUtc(now = new Date()) {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(now);
  const [y, m, d] = iso.split("-").map(Number);
  return { year: y, utcMs: Date.UTC(y, m - 1, d) };
}

function formatIsoUtc(utcMs) {
  return new Date(utcMs).toISOString().slice(0, 10);
}

function shiftIso(baseUtcMs, deltaDays) {
  return formatIsoUtc(baseUtcMs + deltaDays * 86_400_000);
}

function validYmd(year, month, day) {
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return formatIsoUtc(dt.getTime());
}

/**
 * Deterministically parse IST date references (today, yesterday, kal, last week,
 * weekdays, or explicit dates) into { startDate, endDate } YYYY-MM-DD strings, or null.
 */
export function parseIstDateRange(text, now = new Date()) {
  const lower = (text || "").toLowerCase();
  const { year: curYear, utcMs: todayMs } = getIstTodayUtc(now);

  // 1. Explicit YYYY-MM-DD
  const isoMatch = lower.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const date = validYmd(+isoMatch[1], +isoMatch[2], +isoMatch[3]);
    if (date) return { startDate: date, endDate: date };
  }

  // 2. Explicit DD/MM/YYYY, DD-MM-YYYY, or DD/MM
  const dmyMatch = lower.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (dmyMatch) {
    const yr = dmyMatch[3]
      ? dmyMatch[3].length === 2 ? 2000 + +dmyMatch[3] : +dmyMatch[3]
      : curYear;
    const date = validYmd(yr, +dmyMatch[2], +dmyMatch[1]);
    if (date) return { startDate: date, endDate: date };
  }

  // 3. Explicit "23 dec" or "dec 23"
  const dayMon = lower.match(/\b(\d{1,2})\s+([a-z]{3,9})\b/);
  if (dayMon && MONTHS[dayMon[2]]) {
    const date = validYmd(curYear, MONTHS[dayMon[2]], +dayMon[1]);
    if (date) return { startDate: date, endDate: date };
  }
  const monDay = lower.match(/\b([a-z]{3,9})\s+(\d{1,2})\b/);
  if (monDay && MONTHS[monDay[1]]) {
    const date = validYmd(curYear, MONTHS[monDay[1]], +monDay[2]);
    if (date) return { startDate: date, endDate: date };
  }

  // 4. Relative words
  if (/\b(today|aaj)\b/.test(lower)) {
    const date = formatIsoUtc(todayMs);
    return { startDate: date, endDate: date };
  }
  if (/\b(yesterday|kal)\b/.test(lower)) {
    const date = shiftIso(todayMs, -1);
    return { startDate: date, endDate: date };
  }
  if (/\blast\s+week\b/.test(lower)) {
    return { startDate: shiftIso(todayMs, -7), endDate: shiftIso(todayMs, -1) };
  }

  // 5. Most recent weekday (1-7 days ago)
  const words = lower.match(/\b[a-z]+\b/g) || [];
  for (const w of words) {
    if (w in WEEKDAYS) {
      const todayDow = new Date(todayMs).getUTCDay();
      const diff = (todayDow - WEEKDAYS[w] + 7) % 7 || 7;
      const date = shiftIso(todayMs, -diff);
      return { startDate: date, endDate: date };
    }
  }

  return null;
}

const VAGUE_RE = /\b(it|that|this|them|those|woh|wo|uska|uske|uski|kab|when|where|kaha|push|update|status)\b/i;
const EXACT_RE = /\b(exact|quote|link|url|number|otp|code|id|pin|verbatim)\b/i;
const STOP_WORDS = new Set([
  "what", "when", "where", "which", "that", "this", "with", "from", "have",
  "been", "were", "they", "them", "your", "about", "there", "their", "would",
  "could", "should", "kya", "hai", "hain", "tha", "the", "thi", "mein", "aur",
  "kar", "karo", "kiya", "kaise", "kab", "kaha", "woh", "yeh", "mera", "meri",
]);

function enrichQuery(text, recentMessages) {
  const words = (text || "").trim().split(/\s+/).filter(Boolean);
  if (words.length > 5 && !VAGUE_RE.test(text)) return text.trim();

  const prevUserTurns = recentMessages
    .filter((m) => m.role === "user" && m.content !== text)
    .slice(-2)
    .map((m) => m.content)
    .join(" ");

  const extraKeywords = (prevUserTurns.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])
    .filter((w) => !STOP_WORDS.has(w))
    .slice(0, 6);

  return [...new Set([...words, ...extraKeywords])].join(" ").trim();
}

function formatMemoryLine(m) {
  const dateTag = m.happened_on ? ` (${String(m.happened_on).slice(0, 10)})` : "";
  return `[${m.scope}]${dateTag} ${m.gist}`;
}

/**
 * Zero-token server-side recall: loads recent context, applies noise gate,
 * enriches vague follow-ups, searches Neon, and caps output to 3-5 gist lines.
 */
export async function buildRecallContext({ phone, text }) {
  const [recentDesc, storyRows, mindRows] = await Promise.all([
    sql`
      SELECT id, role, content, created_at
      FROM messages
      WHERE phone = ${String(phone)}
      ORDER BY id DESC
      LIMIT 8
    `,
    sql`SELECT story FROM core_story WHERE id = 1`,
    sql`
      SELECT kind, note
      FROM bot_mind
      WHERE active = TRUE
      ORDER BY created_at DESC
      LIMIT 8
    `,
  ]);

  const recentMessages = [...recentDesc].reverse();
  const coreStory = storyRows[0]?.story?.trim() || "";
  const botMind = mindRows.map((r) => `[${r.kind}] ${r.note}`);

  // Gap in hours since the previous message (ignoring the current inbound one if already logged)
  const prevMsg = recentDesc[1] || recentDesc[0];
  const gapHours = prevMsg
    ? Math.round(((Date.now() - new Date(prevMsg.created_at).getTime()) / 3_600_000) * 10) / 10
    : null;

  if (isNoiseMessage(text)) {
    let recalledLines = [];
    if (gapHours !== null && gapHours >= 48) {
      const stale = await sql`
        SELECT scope, gist, happened_on
        FROM memories
        WHERE status = 'active' AND importance >= 4
        ORDER BY pinned DESC, importance DESC, created_at ASC
        LIMIT 1
      `;
      if (stale[0]) recalledLines = [formatMemoryLine(stale[0])];
    }
    return { coreStory, botMind, recentMessages, recalledLines, gapHours };
  }

  const enrichedQuery = enrichQuery(text, recentMessages);
  const dateRange = parseIstDateRange(text);
  const recentIds = recentMessages.map((m) => m.id);
  const recentTextLower = recentMessages.map((m) => m.content.toLowerCase()).join("\n");

  const [memMatches, entityMatches, dateMems, dateEpisodes, verbatimMsgs] = await Promise.all([
    sql`
      SELECT id, scope, gist, happened_on, pinned, importance
      FROM memories
      WHERE status = 'active'
        AND (
          to_tsvector('simple', gist || ' ' || detail) @@ plainto_tsquery('simple', ${enrichedQuery})
          OR gist % ${enrichedQuery}
        )
      ORDER BY pinned DESC, importance DESC, similarity(gist, ${enrichedQuery}) DESC
      LIMIT 5
    `,
    sql`
      SELECT m.id, m.scope, m.gist, m.happened_on, m.pinned, m.importance
      FROM entities e
      JOIN memories m ON m.entity_id = e.id AND m.status = 'active'
      WHERE LOWER(e.name) = ANY(string_to_array(LOWER(${enrichedQuery}), ' '))
         OR e.name % ${enrichedQuery}
         OR EXISTS (
           SELECT 1 FROM unnest(e.aliases) AS a
           WHERE LOWER(${enrichedQuery}) LIKE '%' || LOWER(a) || '%'
         )
      ORDER BY m.pinned DESC, m.importance DESC
      LIMIT 3
    `,
    dateRange
      ? sql`
          SELECT id, scope, gist, happened_on, pinned, importance
          FROM memories
          WHERE status = 'active'
            AND (
              happened_on BETWEEN ${dateRange.startDate}::date AND ${dateRange.endDate}::date
              OR (created_at AT TIME ZONE 'Asia/Kolkata')::date
                 BETWEEN ${dateRange.startDate}::date AND ${dateRange.endDate}::date
            )
          ORDER BY pinned DESC, importance DESC
          LIMIT 3
        `
      : Promise.resolve([]),
    dateRange
      ? sql`
          SELECT id, title, summary, ended_at
          FROM episodes
          WHERE (started_at AT TIME ZONE 'Asia/Kolkata')::date <= ${dateRange.endDate}::date
            AND (ended_at AT TIME ZONE 'Asia/Kolkata')::date >= ${dateRange.startDate}::date
          ORDER BY ended_at DESC
          LIMIT 2
        `
      : Promise.resolve([]),
    EXACT_RE.test(text)
      ? sql`
          SELECT id, role, content
          FROM messages
          WHERE phone = ${String(phone)}
            AND NOT (id = ANY(${recentIds}))
            AND to_tsvector('simple', content) @@ plainto_tsquery('simple', ${enrichedQuery})
          ORDER BY id DESC
          LIMIT 2
        `
      : Promise.resolve([]),
  ]);

  const seenMemIds = new Set();
  const recalledLines = [];

  for (const m of [...dateMems, ...entityMatches, ...memMatches]) {
    if (seenMemIds.has(m.id)) continue;
    seenMemIds.add(m.id);
    if (recentTextLower.includes(m.gist.toLowerCase())) continue;
    recalledLines.push(formatMemoryLine(m));
    if (recalledLines.length >= 5) break;
  }

  for (const ep of dateEpisodes) {
    if (recalledLines.length >= 5) break;
    const label = ep.title ? `${ep.title}: ` : "";
    recalledLines.push(`[episode] ${label}${ep.summary}`);
  }

  for (const msg of verbatimMsgs) {
    if (recalledLines.length >= 5) break;
    const snippet = msg.content.slice(0, 120).replace(/\s+/g, " ");
    recalledLines.push(`[verbatim ${msg.role}] ${snippet}`);
  }

  return { coreStory, botMind, recentMessages, recalledLines, gapHours };
}

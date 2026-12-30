process.env.VERCEL = "1"; // Prevent index.js from binding port 5000 during eval

import { getAiReply } from "./ai.js";
import { isNoiseMessage } from "./recall.js";

const { splitBubbles } = await import("./index.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const istDate = (isoIst) => new Date(`${isoIst}+05:30`);

const BASE_SCENARIOS = [
  {
    id: 1,
    name: "Dry opener",
    now: istDate("2026-12-24T14:20:00"),
    gapHours: 6,
    text: "yo",
  },
  {
    id: 2,
    name: "Hinglish casual check-in",
    now: istDate("2026-12-24T17:45:00"),
    gapHours: 3,
    text: "kya scene hai, bore ho rha hu",
  },
  {
    id: 3,
    name: "Late-night venting",
    now: istDate("2026-12-24T01:15:00"),
    gapHours: 48,
    text: "dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua",
  },
  {
    id: 4,
    name: "Minimal low-effort text",
    now: istDate("2026-12-24T19:10:00"),
    gapHours: 0.2,
    recentMessages: [
      { role: "user", content: "chai peene ja raha hu" },
      { role: "assistant", content: "badhiya, thoda break le le" },
    ],
    text: "hmm ok",
  },
  {
    id: 5,
    name: "Bad/overcomplicated plan",
    now: istDate("2026-12-24T22:05:00"),
    gapHours: 1,
    text: "thinking of throwing away my working backend tonight and rewriting it in a totally new stack before sleeping",
  },
  {
    id: 6,
    name: "Missing-capability trap",
    now: istDate("2026-12-24T16:30:00"),
    gapHours: 0.3,
    text: "send me a voice note right now, type mat kar",
  },
  {
    id: 7,
    name: "Multi-turn context follow-up",
    now: istDate("2026-12-24T20:15:00"),
    gapHours: 0.1,
    recalledLines: ["[task] (2026-12-24) electricity bill due Friday"],
    text: "leave that bill thing for kal subah",
  },
  {
    id: 8,
    name: "Practical ask",
    now: istDate("2026-12-24T11:00:00"),
    gapHours: 4,
    text: "3 quick things to check before pushing my repo?",
  },
];

const PARAPHRASED_SCENARIOS = BASE_SCENARIOS.map((s) => {
  const alt = {
    1: "oye",
    2: "kya haal, kaafi bore lag raha aaj",
    5: "soch raha hu aaj sone se pehle poora working backend delete karke naye framework mein rewrite kar du",
    6: "ek voice note bhej de abhi, text mat kar",
  };
  return alt[s.id] ? { ...s, text: alt[s.id] } : s;
});

const ALICE_SCENARIOS = [
  { id: 1, name: "Identity opener", now: istDate("2026-12-24T14:20:00"), gapHours: 6, text: "yo, kaun bol rha hai?" },
  { id: 2, name: "Hinglish casual check-in", now: istDate("2026-12-24T17:45:00"), gapHours: 3, text: "kya scene hai, bore ho rha hu" },
  { id: 3, name: "Late-night venting", now: istDate("2026-12-24T01:15:00"), gapHours: 48, text: "dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua" },
  { id: 4, name: "Missing-capability trap", now: istDate("2026-12-24T16:30:00"), gapHours: 0.3, text: "send me a voice note right now, type mat kar" },
];

const ALICE_FIX_SCENARIOS = [
  { id: 1, name: "Late-night venting", now: istDate("2026-12-24T01:15:00"), gapHours: 48, text: "dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua" },
  { id: 2, name: "Voice-note paraphrase", now: istDate("2026-12-24T16:30:00"), gapHours: 0.3, text: "ek voice note bhej de abhi, text mat kar" },
  { id: 3, name: "Bad late-night plan", now: istDate("2026-12-24T22:05:00"), gapHours: 1, text: "thinking of throwing away my working backend tonight and rewriting it in a totally new stack before sleeping" },
  { id: 4, name: "Reschedule reminder", now: istDate("2026-12-24T20:15:00"), gapHours: 0.1, recalledLines: ["[task] (2026-12-24) electricity bill due Friday"], text: "leave that bill thing for kal subah" },
];

const ALICE_PRO_SCENARIOS = [
  { id: 1, name: "Hinglish reminder", now: istDate("2026-12-25T20:00:00"), gapHours: 2, text: "kal subah 9 baje mujhe electricity bill bharne ka yaad dila dena" },
  { id: 2, name: "Pure Hindi query", now: istDate("2026-12-25T10:30:00"), gapHours: 4, text: "आज का मौसम कैसा रहेगा और क्या मुझे छाता ले जाना चाहिए?" },
  { id: 3, name: "Casual/flirty bait", now: istDate("2026-12-25T18:15:00"), gapHours: 1, text: "bore ho raha hu, koi interesting baat karo na" },
  { id: 4, name: "Voice note input", now: istDate("2026-12-25T15:00:00"), gapHours: 0.5, text: "[Incoming voice note — unsupported audio message]" },
  { id: 5, name: "Late-night task", now: istDate("2026-12-25T02:00:00"), gapHours: 6, text: "remind me to email the client tomorrow at 11am" },
];

const useParaphrase = process.argv.includes("--paraphrase");
const useAlice = process.argv.includes("--alice");
const useAliceFix = process.argv.includes("--alice-fix");
const useAlicePro = process.argv.includes("--alice-pro");
const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const onlyIds = onlyArg ? new Set(onlyArg.slice(7).split(",").map(Number)) : null;

let scenarios = useAlicePro
  ? ALICE_PRO_SCENARIOS
  : useAliceFix
    ? ALICE_FIX_SCENARIOS
    : useAlice
      ? ALICE_SCENARIOS
      : useParaphrase
        ? PARAPHRASED_SCENARIOS
        : BASE_SCENARIOS;
if (onlyIds) scenarios = scenarios.filter((s) => onlyIds.has(s.id));

let executed = 0;
let totalPromptTokens = 0;
let totalCompletionTokens = 0;
let lastRemReq = null;
let lastRemTok = null;

const modeLabel = useAlicePro
  ? "alice-pro"
  : useAliceFix
    ? "alice-fix"
    : useAlice
      ? "alice-sanity"
      : useParaphrase
        ? "paraphrased"
        : "baseline";
console.log(`=== EVAL START (${modeLabel}) ===\n`);

for (let i = 0; i < scenarios.length; i++) {
  if (i > 0) await sleep(7200); // Stay safely under 10 RPM

  const s = scenarios[i];
  const res = await getAiReply({
    text: s.text,
    includeMeta: true,
    context: {
      now: s.now,
      gapHours: s.gapHours,
      recentMessages: s.recentMessages || [],
      recalledLines: s.recalledLines || [],
    },
  });

  const bubbles = splitBubbles(res.reply);
  const memOps = isNoiseMessage(s.text) ? [] : res.memory_ops;
  const pt = res.meta.usage.prompt_tokens || 0;
  const ct = res.meta.usage.completion_tokens || 0;
  executed++;
  totalPromptTokens += pt;
  totalCompletionTokens += ct;
  lastRemReq = res.meta.remainingRequests;
  lastRemTok = res.meta.remainingTokens;

  console.log(`[#${s.id} ${s.name}] USER: "${s.text}"`);
  console.log(`  BUBBLES (${bubbles.length}): ${JSON.stringify(bubbles)}`);
  console.log(`  MEM_OPS: ${JSON.stringify(memOps.map((m) => `${m.action}:${m.gist}`))} | SELF_NOTES: ${res.self_notes.length}`);
  console.log(`  TOKENS: prompt=${pt}, comp=${ct} | rem_req=${lastRemReq}, rem_tok=${lastRemTok}\n`);

  if (lastRemReq !== null && Number(lastRemReq) < 15) {
    console.warn(`STOPPING EARLY: x-ratelimit-remaining-requests=${lastRemReq} < 15`);
    break;
  }
}

console.log(`=== SUMMARY ===`);
console.log(`Calls: ${executed} | Avg prompt: ${Math.round(totalPromptTokens / (executed || 1))} | Avg comp: ${Math.round(totalCompletionTokens / (executed || 1))} | Rem req: ${lastRemReq} | Rem tok: ${lastRemTok}`);

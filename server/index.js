import express from "express";
import "dotenv/config";
import { getAiReply } from "./ai.js";
import { logMessage } from "./db.js";
import { handleCommand } from "./commands.js";
import { buildRecallContext, isNoiseMessage } from "./recall.js";
import { applyTurnEffects } from "./memoryOps.js";
import { applyReminderOps, processDueReminders } from "./reminders.js";
import dashboardRouter, { extractAuthToken } from "./dashboard.js";

const app = express();
const PORT = process.env.PORT || 5000;
app.use(express.json());

const router = express.Router();

router.get("/hello", async (req, res) => {
  try {
    const result = await sendMessage(process.env.PHONE_NUMBER, "Hi Aman");
    return res.status(result.ok ? 200 : result.status).json(result);
  } catch (err) {
    console.error("Failed in /hello:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get("/webhook", (req, res) => {
  const verifyToken = process.env.VERIFY_TOKEN;
  if (
    verifyToken &&
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === verifyToken
  ) {
    res.send(req.query["hub.challenge"]);
  } else {
    res.sendStatus(403);
  }
});

router.post("/webhook", async (req, res) => {
  // console.log(JSON.stringify(req.body, null, 2));
  const value = req.body?.entry?.[0]?.changes?.[0]?.value;
  const msg = value?.messages?.[0];
  const wamid = msg?.id ?? null;
  const text = msg?.text?.body;
  const from = msg?.from;

  if (from == process.env.PHONE_NUMBER && msg) {
    try {
      const contentToLog = text || `[unsupported media: ${msg.type || "unknown"}]`;
      const insertedId = await logMessage({
        wamid,
        phone: from,
        role: "user",
        content: contentToLog,
      });
      if (wamid && !insertedId) {
        console.log("Duplicate wamid skipped:", wamid);
        return res.sendStatus(200);
      }

      if (!text) {
        const notice = "I currently handle text messages only. Please send your request as text.";
        const result = await sendMessage(from, notice);
        if (result.ok) {
          await logMessage({
            wamid: result.data?.messages?.[0]?.id ?? null,
            phone: from,
            role: "assistant",
            content: notice,
          });
        }
        return res.sendStatus(200);
      }

      await markReadAndTyping(wamid, true);

      const commandReply = await handleCommand(text, from);
      if (commandReply !== null) {
        const result = await sendMessage(from, commandReply);
        if (result.ok) {
          await logMessage({
            wamid: result.data?.messages?.[0]?.id ?? null,
            phone: from,
            role: "assistant",
            content: commandReply,
          });
        }
        return res.status(result.ok ? 200 : result.status).json(result);
      }

      const context = await buildRecallContext({ phone: from, text });
      const turn = await getAiReply({ text, context });
      console.log("AI turn:", turn);

      const [burst] = await Promise.all([
        sendBurst(from, turn.reply, wamid),
        applyTurnEffects({
          memory_ops: isNoiseMessage(text) ? [] : turn.memory_ops,
          self_notes: turn.self_notes,
        }),
        isNoiseMessage(text)
          ? Promise.resolve()
          : applyReminderOps(from, turn.reminder_ops),
      ]);

      if (burst.ok) {
        const outWamid = burst.results?.[0]?.data?.messages?.[0]?.id ?? null;
        await logMessage({
          wamid: outWamid,
          phone: from,
          role: "assistant",
          content: turn.reply,
        });
      }

      return res.status(burst.ok ? 200 : burst.status).json(burst);
    } catch (err) {
      console.error("Failed in /webhook:", err);
      // Return 200 so Meta does not endlessly retry a failing webhook payload
      return res.status(200).json({ ok: false, error: err.message });
    }
  }
  return res.sendStatus(200);
});

export async function reply(to, message) {
  if (message == "hi") {
    const result = await sendMessage(to, "hello");
    if (!result.ok) {
      console.log(result.status);
    }
  }
}

router.post("/test", (req, res) => {
  res.status(200).json({ ok: true, message: "Test endpoint working" });
});

function isAuthorizedCronOrDash(req) {
  const dashToken = (process.env.DASHBOARD_TOKEN || "").trim();
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (!dashToken && !cronSecret) return true;

  const provided =
    extractAuthToken(req) ||
    String(req.headers["x-cron-secret"] || req.query?.secret || "").trim();
  return Boolean(
    (dashToken && provided === dashToken) ||
    (cronSecret && provided === cronSecret),
  );
}

router.all("/reminders/run", async (req, res) => {
  if (!isAuthorizedCronOrDash(req)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const result = await processDueReminders({ sendMessageFn: sendMessage });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error("Failed in /reminders/run:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.all("/reminders/test", async (req, res) => {
  if (!isAuthorizedCronOrDash(req)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const phone = process.env.PHONE_NUMBER;
    if (!phone) {
      return res.status(400).json({ ok: false, error: "PHONE_NUMBER is not configured" });
    }
    const result = await sendMessage(phone, "Cron verified");
    return res.status(result.ok ? 200 : result.status).json(result);
  } catch (err) {
    console.error("Failed in /reminders/test:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.use("/dashboard", dashboardRouter);

// Mount routes at both root and /api so local and Vercel rewrites work identically
app.use("/", router);
app.use("/api", router);

export async function sendMessage(to, text) {
  const payload = {
    messaging_product: "whatsapp",
    to: String(to),
    type: "text",
    text: {
      body: text,
    },
  };
  const response = await fetch(
    `https://graph.facebook.com/v25.0/${process.env.PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        "Content-type": "application/json",
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify(payload),
    },
  );

  const result = await response.json();

  if (!response.ok) {
    console.error(
      `HTTP error! at sendmessage func, Status: ${response.status}`,
      result,
    );
  } else {
    // console.log("msg accepted by Meta:", result);
  }

  return { ok: response.ok, status: response.status, data: result };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function typingDelayMs(text) {
  const base = Math.min(2600, Math.max(600, (text?.length || 0) * 35));
  return base + Math.floor(Math.random() * 350);
}

/**
 * Mark an inbound message as read (blue ticks) and optionally show "typing..." in WhatsApp.
 */
export async function markReadAndTyping(wamid, showTyping = true) {
  if (!wamid) return;
  try {
    const payload = {
      messaging_product: "whatsapp",
      status: "read",
      message_id: wamid,
      ...(showTyping ? { typing_indicator: { type: "text" } } : {}),
    };
    const response = await fetch(
      `https://graph.facebook.com/v25.0/${process.env.PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          "Content-type": "application/json",
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        },
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      console.warn("markReadAndTyping failed:", response.status, await response.text());
    }
  } catch (err) {
    console.warn("markReadAndTyping error:", err.message);
  }
}

/**
 * Split a reply on newlines into max 3 short WhatsApp bubbles with
 * sentence-length-based typing indicators between bubbles.
 */
export function splitBubbles(text) {
  const rawLines = (text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) return [];
  return rawLines.length <= 3
    ? rawLines
    : [rawLines[0], rawLines[1], rawLines.slice(2).join(" ")];
}

export async function sendBurst(to, text, replyToWamid = null) {
  const bubbles = splitBubbles(text);
  if (bubbles.length === 0) return { ok: true, status: 200, results: [] };

  const results = [];
  for (let i = 0; i < bubbles.length; i++) {
    if (i > 0) {
      await markReadAndTyping(replyToWamid, true);
      await sleep(typingDelayMs(bubbles[i]));
    }
    const res = await sendMessage(to, bubbles[i]);
    results.push({ bubble: bubbles[i], ...res });
    if (!res.ok) {
      return { ok: false, status: res.status, results };
    }
  }

  return { ok: true, status: 200, results };
}

app.get("/privacy", (req, res) => {
  res.status(200).type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Privacy Policy — DevCraft Web Studio Assistant</title>
</head>
<body style="max-width:700px;margin:40px auto;font-family:sans-serif;line-height:1.6;padding:0 16px;">
  <h1>Privacy Policy</h1>
  <p>Last updated: December 22, 2026</p>
  <p>This WhatsApp assistant operated by DevCraft Web Studio is used for personal productivity tasks such as saving notes and reminders.</p>
  <h2>Data Collected</h2>
  <p>Messages, phone numbers, timestamps sent to this WhatsApp number, and standard server request logs are processed only to generate automated replies and handle requested actions.</p>
  <h2>How Data Is Used</h2>
  <p>Data is processed solely to operate the assistant's replies and reminders. It is not sold or shared with third parties for advertising.</p>
  <h2 id="data-deletion">Data Deletion</h2>
  <p>To request modification or deletion of any stored messages or personal data, email <a href="mailto:amansinghbisht.dev@gmail.com">amansinghbisht.dev@gmail.com</a> with the phone number used to message the assistant. Requests are handled promptly.</p>
</body>
</html>`);
});

app.get("/terms", (req, res) => {
  res.status(200).type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Terms of Service — DevCraft Web Studio Assistant</title>
</head>
<body style="max-width:700px;margin:40px auto;font-family:sans-serif;line-height:1.6;padding:0 16px;">
  <h1>Terms of Service</h1>
  <p>Last updated: December 22, 2026</p>
  <p>This automated WhatsApp assistant is operated by DevCraft Web Studio for personal productivity use and is provided as-is.</p>
  <p>For questions, email <a href="mailto:amansinghbisht.dev@gmail.com">amansinghbisht.dev@gmail.com</a>.</p>
</body>
</html>`);
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`listening to PORT http://localhost:${PORT}`);
  });
}

export default app;

// @mentor: can you check my error handing and give me suggestions

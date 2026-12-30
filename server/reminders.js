import { sql, logMessage } from "./db.js";

function formatIstDue(dateInput) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
  }).format(new Date(dateInput));
}

function getIstDayKey(dateInput) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(new Date(dateInput));
}

function getIstHour(dateInput) {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hour12: false,
    }).format(new Date(dateInput)),
  );
}

function clampImportance(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 3;
  return Math.max(1, Math.min(5, Math.round(num)));
}

/**
 * Persist reminder_ops emitted by the AI turn into the reminders table.
 */
export async function applyReminderOps(phone, reminderOps = []) {
  if (!phone || !Array.isArray(reminderOps) || reminderOps.length === 0) return;

  for (const op of reminderOps) {
    const title = (op?.title || "").trim();
    if (!title) continue;

    if (op.action === "complete" || op.action === "cancel") {
      const nextStatus = op.action === "complete" ? "done" : "cancelled";
      await sql`
        UPDATE reminders
        SET status = ${nextStatus}, updated_at = NOW()
        WHERE phone = ${String(phone)}
          AND status = 'pending'
          AND (LOWER(title) = LOWER(${title}) OR title % ${title})
      `;
      continue;
    }

    if (op.action === "create") {
      const parsedDue = op.due_at_iso ? new Date(op.due_at_iso) : null;
      if (!parsedDue || Number.isNaN(parsedDue.getTime())) continue;

      await sql`
        INSERT INTO reminders (phone, title, due_at, importance)
        VALUES (
          ${String(phone)},
          ${title},
          ${parsedDue.toISOString()},
          ${clampImportance(op.importance)}
        )
      `;
    }
  }
}

function determineStage(dueAt, now = new Date()) {
  const dueMs = new Date(dueAt).getTime();
  const nowMs = now.getTime();
  const diffMs = dueMs - nowMs;

  if (diffMs <= 5 * 60_000) return "due";
  if (diffMs <= 20 * 60_000) return "15m";
  if (diffMs <= 65 * 60_000) return "1h";

  const sameIstDay = getIstDayKey(dueAt) === getIstDayKey(now);
  const istHour = getIstHour(now);
  if (sameIstDay && istHour >= 8 && diffMs > 65 * 60_000) {
    return "morning";
  }
  return null;
}

function buildReminderText(rem, stage) {
  const dueStr = formatIstDue(rem.due_at);
  if (stage === "due") return `Reminder due now: ${rem.title} (${dueStr} IST).`;
  if (stage === "15m") return `Reminder in 15 minutes: ${rem.title} (${dueStr} IST).`;
  if (stage === "1h") return `Reminder in 1 hour: ${rem.title} (${dueStr} IST).`;
  return `Today's reminder: ${rem.title} at ${dueStr} IST.`;
}

/**
 * Evaluate pending reminders and send staged WhatsApp alerts (morning, 1h, 15m, due).
 */
export async function processDueReminders({ sendMessageFn, now = new Date() } = {}) {
  const pending = await sql`
    SELECT id, phone, title, due_at, importance, sent_stages
    FROM reminders
    WHERE status = 'pending'
      AND due_at <= ${new Date(now.getTime() + 18 * 3600_000).toISOString()}
    ORDER BY due_at ASC
    LIMIT 50
  `;

  const details = [];
  let sentCount = 0;

  for (const rem of pending) {
    const stage = determineStage(rem.due_at, now);
    if (!stage) continue;

    const alreadySent = Array.isArray(rem.sent_stages) && rem.sent_stages.includes(stage);
    if (alreadySent) continue;

    const text = buildReminderText(rem, stage);
    let ok = true;
    let outWamid = null;

    if (sendMessageFn) {
      const res = await sendMessageFn(rem.phone, text);
      ok = Boolean(res?.ok);
      outWamid = res?.data?.messages?.[0]?.id ?? null;
    }

    if (ok) {
      sentCount += 1;
      const nextStatus = stage === "due" ? "done" : "pending";
      await sql`
        UPDATE reminders
        SET sent_stages = array_append(sent_stages, ${stage}),
            status = ${nextStatus},
            updated_at = NOW()
        WHERE id = ${rem.id}
      `;
      if (sendMessageFn) {
        await logMessage({
          wamid: outWamid,
          phone: rem.phone,
          role: "assistant",
          content: text,
        });
      }
    }

    details.push({ id: rem.id, title: rem.title, stage, ok });
  }

  return { checked: pending.length, sent: sentCount, details };
}

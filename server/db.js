import { neon } from "@neondatabase/serverless";
import "dotenv/config";

if (!process.env.DATABASE_URL) {
  throw new Error("Missing DATABASE_URL in environment variables");
}

/**
 * Serverless HTTP SQL client for Neon Postgres.
 * Usage: const rows = await sql`SELECT 1 AS ok`;
 */
export const sql = neon(process.env.DATABASE_URL);

/**
 * Save a chat message to Postgres, ignoring duplicate Meta webhook retries via wamid.
 * Returns the inserted row id, or null if the wamid already existed.
 */
export async function logMessage({ wamid = null, phone, role, content }) {
  const rows = await sql`
    INSERT INTO messages (wamid, phone, role, content)
    VALUES (${wamid}, ${String(phone)}, ${role}, ${content})
    ON CONFLICT (wamid) DO NOTHING
    RETURNING id
  `;
  return rows[0]?.id ?? null;
}

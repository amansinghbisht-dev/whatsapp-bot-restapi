<div align="center">

# Alice — WhatsApp AI Assistant (Phase 1)

Express + WhatsApp Cloud API + Groq + Neon Serverless Postgres personal assistant, configured for local development (ngrok) and Vercel serverless deployment.

</div>

## Phase 1 Architecture

- **Two-Model Groq Split:**
  - `CHAT_MODEL` (`qwen/qwen3.8-27b`, `reasoning_effort: "none"`, strict JSON Schema): live WhatsApp replies in natural English, returning `{ reply, memory_ops, self_notes }`.
  - `MAINTENANCE_MODEL` (`openai/gpt-oss-120b`, `reasoning_effort: "low"`): offline `/digest` and `/reflect` jobs, plus automatic HTTP `429` fallback.
- **Neon Serverless Postgres (`@neondatabase/serverless` HTTP driver):**
  - 6 tables defined in `server/schema.sql`: `messages` (`UNIQUE wamid` deduplication), `entities`, `memories` (`JSONB data`, `tags TEXT[]`, `pg_trgm`, `'simple'` FTS), `episodes`, `core_story`, and `bot_mind`.
- **Zero-Token Server-Side Recall (`server/recall.js`):**
  - Noise gate for filler messages, local follow-up query enrichment, deterministic IST date parser (`today`, `yesterday`, `kal`, `last week`, weekdays, explicit dates), entity/FTS/trigram search, and 5-line context cap.
- **Humanized Delivery (`server/index.js`):**
  - `sendBurst()` splits replies on newlines into up to 3 short bubbles with 0.5–1.2s pauses.

## WhatsApp Commands (Zero AI Tokens for Audit)

| Command | Description |
| :--- | :--- |
| `/who <name>` | Search `entities` (name, aliases, trigram) and linked active memories |
| `/find <word or YYYY-MM-DD>` | Search `memories` and `messages` by keyword or IST date |
| `/mem` | List top active and pinned memories |
| `/story` | View the compact `core_story` shared-history digest |
| `/mind` | List active `bot_mind` behavioral rules |
| `/forget <id>` | Soft-delete (`status = 'archived'`) a memory by ID |
| `/digest` | Compress unsummarized messages into `episodes` and refresh `core_story` |
| `/reflect` | Audit recent replies and refine `bot_mind` rules |

## Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/hello` or `/api/hello` | Send a test `"Hi Aman"` message |
| `GET` | `/webhook` or `/api/webhook` | Meta WhatsApp webhook verification (`hub.mode`, `hub.verify_token`, `hub.challenge`) |
| `POST` | `/webhook` or `/api/webhook` | Inbound WhatsApp webhook with `wamid` dedup, commands, recall, and `sendBurst()` |
| `POST` | `/test` or `/api/test` | JSON test endpoint (`{ ok: true }`) |
| `GET` | `/privacy`, `/terms` | Privacy Policy and Terms of Service pages |

## Project Structure

```text
server/
  index.js        # Express app, Meta webhook, sendMessage(), splitBubbles(), sendBurst()
  db.js           # Neon HTTP SQL client + logMessage() with wamid dedup
  schema.sql      # 6-table Postgres schema + pg_trgm / FTS / GIN indexes
  recall.js       # Noise gate, IST date parser, zero-token buildRecallContext()
  ai.js           # Alice persona prompt, strict JSON schema, 429 fallback
  memoryOps.js    # Safe JSON.parse(), entity upsert, memory upsert/resolve/supersede
  commands.js     # /who, /find, /mem, /story, /mind, /forget, /digest, /reflect
  maintenance.js  # Offline /digest and /reflect jobs on MAINTENANCE_MODEL
```

## Quick Start

```bash
# Install frontend & backend dependencies
npm install
npm --prefix server install

# Configure environment variables
cp server/.env.example server/.env

# Run server schema in Neon SQL Editor: server/schema.sql

# Run backend locally (inside server/)
node --watch index.js

# Run frontend (Vite)
npm run dev
```

## Environment Variables (`server/.env`)

- `PORT` (default `5000`)
- `VERIFY_TOKEN`, `WHATSAPP_TOKEN`, `PHONE_NUMBER_ID`, `PHONE_NUMBER`
- `GROQ_API_KEY`, `CHAT_MODEL`, `MAINTENANCE_MODEL`
- `DATABASE_URL` (Neon Postgres connection string)

## Roadmap (Next Phases)

- **Phase 2:** Typing indicator, interactive reply buttons, voice notes (Whisper + TTS), Qwen vision OCR, scheduled Utility template reminders, live browsing & utility APIs (weather API, news browsing), and action drafts (train ticket booking drafts, email drafts).
- **Phase 3:** `pgvector` semantic embeddings and web/Telegram dashboard.

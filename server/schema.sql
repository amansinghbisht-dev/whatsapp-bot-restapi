-- Enable trigram extension for typo-tolerant and Hinglish similarity matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Raw archive of every inbound and outbound WhatsApp message
CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  wamid TEXT UNIQUE,
  phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_phone_created
  ON messages (phone, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_content_fts
  ON messages USING GIN (to_tsvector('simple', content));

-- 2. People, projects, places, apps, and recurring topics
CREATE TABLE IF NOT EXISTS entities (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  gist TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, type)
);

CREATE INDEX IF NOT EXISTS idx_entities_aliases
  ON entities USING GIN (aliases);

CREATE INDEX IF NOT EXISTS idx_entities_name_trgm
  ON entities USING GIN (name gin_trgm_ops);

-- 3. Flexible schema-less memories (open scope, no rigid enum)
CREATE TABLE IF NOT EXISTS memories (
  id BIGSERIAL PRIMARY KEY,
  scope TEXT NOT NULL,
  gist TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  tags TEXT[] NOT NULL DEFAULT '{}',
  importance SMALLINT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  happened_on DATE,
  expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'resolved', 'superseded', 'archived')),
  superseded_by BIGINT REFERENCES memories(id) ON DELETE SET NULL,
  entity_id BIGINT REFERENCES entities(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_memories_fts
  ON memories USING GIN (to_tsvector('simple', gist || ' ' || detail));

CREATE INDEX IF NOT EXISTS idx_memories_gist_trgm
  ON memories USING GIN (gist gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_memories_tags
  ON memories USING GIN (tags);

CREATE INDEX IF NOT EXISTS idx_memories_active_rank
  ON memories (status, pinned DESC, importance DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memories_happened_on
  ON memories (happened_on);

-- 4. Dense dated summaries (~40-70 tokens) of past chat chunks
CREATE TABLE IF NOT EXISTS episodes (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  entity_names TEXT[] NOT NULL DEFAULT '{}',
  start_msg_id BIGINT REFERENCES messages(id) ON DELETE SET NULL,
  end_msg_id BIGINT REFERENCES messages(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_episodes_fts
  ON episodes USING GIN (to_tsvector('simple', title || ' ' || summary));

CREATE INDEX IF NOT EXISTS idx_episodes_ended_at
  ON episodes (ended_at DESC);

-- 5. Single compact shared-history digest (~250-350 tokens)
CREATE TABLE IF NOT EXISTS core_story (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  story TEXT NOT NULL DEFAULT '',
  last_msg_id BIGINT REFERENCES messages(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO core_story (id, story)
VALUES (1, '')
ON CONFLICT (id) DO NOTHING;

-- 6. Bot-only self-improvement lessons, mistakes, wins, and voice notes
CREATE TABLE IF NOT EXISTS bot_mind (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('lesson', 'mistake', 'win', 'playbook', 'voice')),
  note TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_mind_active
  ON bot_mind (active, kind, created_at DESC);

-- 7. Scheduled reminders with stage tracking (morning, 1h, 15m, due)
CREATE TABLE IF NOT EXISTS reminders (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  title TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  importance SMALLINT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  sent_stages TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'done', 'cancelled')),
  memory_id BIGINT REFERENCES memories(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reminders_pending_due
  ON reminders (status, due_at);

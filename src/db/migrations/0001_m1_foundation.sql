CREATE TABLE IF NOT EXISTS warera_guilds (
  guild_id TEXT PRIMARY KEY,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warera_global_links (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  warera_player_id TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unlinked_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS warera_global_links_active_discord_uidx ON warera_global_links(discord_user_id) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS warera_global_links_active_player_uidx ON warera_global_links(warera_player_id) WHERE unlinked_at IS NULL;

CREATE TABLE IF NOT EXISTS warera_guild_memberships (
  guild_id TEXT NOT NULL REFERENCES warera_guilds(guild_id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('inactive', 'pending', 'approved', 'rejected')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, discord_user_id)
);

CREATE TABLE IF NOT EXISTS warera_web_sessions (
  id_hash TEXT PRIMARY KEY,
  session_json JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warera_web_sessions_expiry_idx ON warera_web_sessions(expires_at);

CREATE TABLE IF NOT EXISTS warera_audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guild_id TEXT REFERENCES warera_guilds(guild_id) ON DELETE SET NULL,
  actor_discord_id TEXT,
  event_type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warera_audit_guild_created_idx ON warera_audit_events(guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS warera_sync_jobs (
  guild_id TEXT PRIMARY KEY REFERENCES warera_guilds(guild_id) ON DELETE CASCADE,
  next_sync_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warera_approval_settings (
  guild_id TEXT PRIMARY KEY REFERENCES warera_guilds(guild_id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  review_channel_id TEXT,
  notification_template TEXT NOT NULL DEFAULT '',
  reviewer_role_ids TEXT[] NOT NULL DEFAULT '{}',
  trusted_bot_admin_role_ids TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS warera_approval_requests (
  id UUID PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES warera_guilds(guild_id) ON DELETE CASCADE,
  request_type TEXT NOT NULL CHECK (request_type ~ '^[a-z][a-z0-9_]{1,63}$'),
  discord_user_id TEXT NOT NULL,
  warera_player_id TEXT NOT NULL,
  player_username TEXT,
  country_id TEXT,
  payload JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  reviewer_discord_id TEXT,
  decision_reason TEXT,
  review_channel_id TEXT,
  review_message_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS warera_approval_one_pending_request_uidx
  ON warera_approval_requests(guild_id,request_type,discord_user_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS warera_approval_queue_idx
  ON warera_approval_requests(guild_id,status,requested_at DESC);

CREATE TABLE IF NOT EXISTS warera_approval_outbox (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES warera_approval_requests(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('notify_reviewers','notify_requester','apply_approved_request')),
  payload JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(request_id,event_type)
);
CREATE INDEX IF NOT EXISTS warera_approval_outbox_pending_idx
  ON warera_approval_outbox(status,available_at,id);

CREATE TABLE IF NOT EXISTS warera_embassy_mappings (
  guild_id TEXT NOT NULL REFERENCES warera_guilds(guild_id) ON DELETE CASCADE,
  country_id TEXT NOT NULL,
  ambassador_role_id TEXT,
  channel_id TEXT,
  updated_by_discord_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(guild_id,country_id),
  CHECK (ambassador_role_id IS NOT NULL OR channel_id IS NOT NULL)
);

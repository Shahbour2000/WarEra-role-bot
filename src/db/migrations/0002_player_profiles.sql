CREATE TABLE IF NOT EXISTS warera_player_profiles (
  player_id TEXT PRIMARY KEY,
  username TEXT,
  normalized_profile JSONB NOT NULL,
  raw_profile JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warera_player_profiles_fetched_at_idx ON warera_player_profiles(fetched_at DESC);

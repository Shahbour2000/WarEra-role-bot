ALTER TABLE warera_global_links
  ADD COLUMN IF NOT EXISTS method TEXT NOT NULL DEFAULT 'legacy_unverified',
  ADD COLUMN IF NOT EXISTS company_id TEXT,
  ADD COLUMN IF NOT EXISTS verification_attempt_id UUID,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='warera_global_links_method_check') THEN
    ALTER TABLE warera_global_links ADD CONSTRAINT warera_global_links_method_check
      CHECK (method IN ('company_verified','legacy_unverified','admin_forced','staff_approved'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS warera_verification_attempts (
  id UUID PRIMARY KEY,
  origin_guild_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  warera_player_id TEXT NOT NULL,
  player_username TEXT,
  code_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','expired','cancelled','locked','superseded')),
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  check_count INTEGER NOT NULL DEFAULT 0 CHECK (check_count >= 0),
  last_check_at TIMESTAMPTZ,
  check_lease_token UUID,
  check_lease_expires_at TIMESTAMPTZ,
  last_result TEXT,
  verified_company_id TEXT,
  closed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS warera_verification_one_pending_discord_uidx
  ON warera_verification_attempts(discord_user_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS warera_verification_attempts_created_idx
  ON warera_verification_attempts(discord_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS warera_verification_attempts_player_idx
  ON warera_verification_attempts(warera_player_id,status);


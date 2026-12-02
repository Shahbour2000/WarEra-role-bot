CREATE TABLE IF NOT EXISTS warera_organization_snapshots (
  snapshot_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('party', 'mu', 'government')),
  organization_id TEXT NOT NULL,
  source_complete BOOLEAN NOT NULL,
  normalized_data JSONB NOT NULL,
  raw_data JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS warera_org_snapshots_latest_idx
  ON warera_organization_snapshots(kind, organization_id, fetched_at DESC, snapshot_id DESC);

CREATE TABLE IF NOT EXISTS warera_organization_people (
  snapshot_id BIGINT NOT NULL REFERENCES warera_organization_snapshots(snapshot_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('party', 'mu', 'government')),
  organization_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  source_procedure TEXT NOT NULL,
  source_path TEXT NOT NULL,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (snapshot_id, source_path, player_id)
);
CREATE INDEX IF NOT EXISTS warera_org_people_player_idx ON warera_organization_people(player_id, kind);

CREATE OR REPLACE VIEW warera_organization_people_profiles AS
  SELECT p.snapshot_id, p.kind, p.organization_id, p.player_id, p.source_procedure, p.source_path, p.attributes,
         profile.normalized_profile AS player_profile
  FROM warera_organization_people p
  LEFT JOIN warera_player_profiles profile ON profile.player_id=p.player_id;

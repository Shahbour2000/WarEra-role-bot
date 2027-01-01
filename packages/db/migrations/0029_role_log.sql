-- 0029: role change log (hardening plan, stage 4 / owner decision 6). Additive only: off everywhere until a server switches it on.
-- role_log_after is the switch and the delivery position: NULL = off, else the last audit_events.id already posted.
ALTER TABLE guilds ADD COLUMN role_log_channel_id text;
ALTER TABLE guilds ADD COLUMN role_log_after bigint;
ALTER TABLE guilds ADD CONSTRAINT guilds_rlog_channel_chk CHECK (role_log_channel_id IS NULL OR role_log_channel_id ~ '^[0-9]{5,25}$'),
  ADD CONSTRAINT guilds_rlog_required_chk CHECK (role_log_after IS NULL OR role_log_channel_id IS NOT NULL);
CREATE INDEX audit_events_role_changes ON audit_events (guild_id, id) WHERE action = 'sync.roles_changed';

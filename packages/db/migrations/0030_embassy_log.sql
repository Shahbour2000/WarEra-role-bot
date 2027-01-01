-- 0030: embassy log (hardening plan, stage 4 / owner decision 6). Additive only, same shape as the role log (0029): off until a server switches it on.
ALTER TABLE guilds ADD COLUMN embassy_log_channel_id text;
ALTER TABLE guilds ADD COLUMN embassy_log_after bigint;
ALTER TABLE guilds ADD CONSTRAINT guilds_elog_channel_chk CHECK (embassy_log_channel_id IS NULL OR embassy_log_channel_id ~ '^[0-9]{5,25}$'),
  ADD CONSTRAINT guilds_elog_required_chk CHECK (embassy_log_after IS NULL OR embassy_log_channel_id IS NOT NULL);
CREATE INDEX audit_events_embassy ON audit_events (guild_id, id) WHERE action LIKE 'embassy.%';

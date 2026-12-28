-- Owner decision: a custom position with no holder loses its role after a delay the server chooses (6 / 12 / 24 hours).
-- NULL = off (manual removal only). It stays off until the dashboard can show and change it.
ALTER TABLE guilds ADD COLUMN vacancy_removal_hours int CHECK (vacancy_removal_hours IN (6, 12, 24));
ALTER TABLE role_mappings ADD COLUMN vacant_since timestamptz;
-- The clock restarts when the delay or the country really changes: nobody loses a role on time counted under other rules.
CREATE FUNCTION restart_vacancy_clocks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE role_mappings SET vacant_since = NULL WHERE guild_id = NEW.guild_id AND vacant_since IS NOT NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER guilds_restart_vacancy AFTER UPDATE OF country_id, vacancy_removal_hours ON guilds FOR EACH ROW
  WHEN (OLD.country_id IS DISTINCT FROM NEW.country_id OR OLD.vacancy_removal_hours IS DISTINCT FROM NEW.vacancy_removal_hours)
  EXECUTE FUNCTION restart_vacancy_clocks();

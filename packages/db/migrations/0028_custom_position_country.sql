-- Owner plan (section 4, last row): a custom position belongs to the country it was saved for. After the server changes country the
-- mapping is kept but paused (nothing granted, nothing removed) until it is removed and saved again, or the country is changed back.
ALTER TABLE role_mappings ADD COLUMN country_id text;
UPDATE role_mappings m SET country_id = g.country_id FROM guilds g WHERE g.guild_id = m.guild_id AND m.kind = 'government_custom';
CREATE FUNCTION stamp_custom_position_country() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.country_id IS NULL THEN SELECT country_id INTO NEW.country_id FROM guilds WHERE guild_id = NEW.guild_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER role_mappings_custom_country BEFORE INSERT ON role_mappings FOR EACH ROW
  WHEN (NEW.kind = 'government_custom') EXECUTE FUNCTION stamp_custom_position_country();

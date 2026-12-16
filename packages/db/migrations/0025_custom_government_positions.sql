-- 0025 (WarEra Stage 5b; was 0020 before rebasing onto AoN Phases 4-6.1): custom government positions mapped to Discord roles.
-- Additive and forward-only: the allowed set of role kinds only GROWS (every existing row stays valid) and two NULL-able/defaulted columns are added.
--   government_custom : game_ref = "<title>|<normalized label>" (see core/custom-positions.ts); one Discord role per position per server.
--   created_by_bot    : the bot created the Discord role specifically for this mapping (the ONLY case in which the bot may ever delete that Discord role).
--   display_label     : the label as the administrator saw / typed it (the key stores the normalized form).
ALTER TABLE role_mappings DROP CONSTRAINT role_mappings_kind_check;
ALTER TABLE role_mappings ADD CONSTRAINT role_mappings_kind_check CHECK (kind IN (
  'president','vice_president','minister_defense','minister_foreign','minister_economy','congress','government_role',
  'citizen','party_member','party_leader','party_role','unit_member','unit_leader','alliance_member','alliance_leader',
  'build_war','build_eco','build_hybrid',
  'proxy_citizen','country_party_member','country_party_president','country_unit_member','country_unit_leader','country_unit_owner',
  'ministers','country_party_treasurer','country_party_council','government_custom'));
ALTER TABLE role_mappings ADD CONSTRAINT role_mappings_custom_ref CHECK (kind <> 'government_custom' OR (position('|' in game_ref) > 1 AND length(game_ref) > 2));
ALTER TABLE role_mappings ADD COLUMN created_by_bot boolean NOT NULL DEFAULT false;
ALTER TABLE role_mappings ADD COLUMN display_label text;
-- a custom position is mapped at most once per server, and a created-by-bot flag only makes sense for a custom position
CREATE UNIQUE INDEX role_mappings_one_per_custom_position ON role_mappings (guild_id, game_ref) WHERE kind = 'government_custom';
ALTER TABLE role_mappings ADD CONSTRAINT role_mappings_bot_created_only_custom CHECK (created_by_bot = false OR kind = 'government_custom');

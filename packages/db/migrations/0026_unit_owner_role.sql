-- 0026 (WarEra): `unit_owner` — the owner of ONE military unit (game_ref = unit id), for military-unit and general servers.
-- Additive and forward-only: the allowed set of role kinds only GROWS; no row changes.
ALTER TABLE role_mappings DROP CONSTRAINT role_mappings_kind_check;
ALTER TABLE role_mappings ADD CONSTRAINT role_mappings_kind_check CHECK (kind IN (
  'president','vice_president','minister_defense','minister_foreign','minister_economy','congress','government_role',
  'citizen','party_member','party_leader','party_role','unit_member','unit_leader','unit_owner','alliance_member','alliance_leader',
  'build_war','build_eco','build_hybrid',
  'proxy_citizen','country_party_member','country_party_president','country_unit_member','country_unit_leader','country_unit_owner',
  'ministers','country_party_treasurer','country_party_council','government_custom'));

import { z } from 'zod';
export const COMMUNITY_KINDS = ['country', 'party', 'military_unit'] as const;
export const ROLE_MAPPING_KINDS = ['citizen', 'president', 'vice_president', 'congress_member', 'party_member', 'party_president', 'party_council', 'party_treasurer', 'unit_member', 'unit_leader', 'unit_owner'] as const;
export type CommunityKind = typeof COMMUNITY_KINDS[number];
export type RoleMappingKind = typeof ROLE_MAPPING_KINDS[number];
export interface GuildBotConfig { community?: { kind: CommunityKind; entityId: string; name: string }; roleMappings: Record<string, string> }
const configSchema = z.object({ community: z.object({ kind: z.enum(COMMUNITY_KINDS), entityId: z.string(), name: z.string() }).optional(), roleMappings: z.record(z.string(), z.string()).optional() }).passthrough();
export function parseGuildBotConfig(value: unknown): GuildBotConfig {
  const parsed = configSchema.safeParse(value ?? {});
  return parsed.success ? { ...(parsed.data.community ? { community: parsed.data.community } : {}), roleMappings: parsed.data.roleMappings ?? {} } : { roleMappings: {} };
}
export function mappingKey(kind: RoleMappingKind, entityId?: string): string { return `${kind}:${entityId ?? 'guild'}`; }
export function mappingAllowed(community: CommunityKind, kind: RoleMappingKind, entityId?: string): boolean {
  if (community === 'party') return ['party_member', 'party_president', 'party_council', 'party_treasurer'].includes(kind) && !entityId;
  if (community === 'military_unit') return ['unit_member', 'unit_leader', 'unit_owner'].includes(kind) && !entityId;
  if (community === 'country') {
    if (['citizen', 'president', 'vice_president', 'congress_member', 'party_president', 'party_council', 'party_treasurer', 'unit_leader', 'unit_owner'].includes(kind)) return !entityId;
    return ['party_member', 'unit_member'].includes(kind) && !!entityId;
  }
  return false;
}

export async function setGuildCommunity(db: { query(sql: string, values?: unknown[]): Promise<unknown> }, guildId: string, community: GuildBotConfig['community'], actorId: string): Promise<void> {
  if (!community) throw new Error('community_required');
  await db.query(`INSERT INTO warera_guilds(guild_id,config) VALUES($1,jsonb_build_object('community',$2::jsonb,'roleMappings','{}'::jsonb)) ON CONFLICT(guild_id) DO UPDATE SET config=warera_guilds.config || jsonb_build_object('community',$2::jsonb),updated_at=now()`, [guildId, JSON.stringify(community)]);
  await db.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'community_config_updated',$3)`, [guildId, actorId, { kind: community.kind, entityId: community.entityId }]);
}
export async function setGuildRoleMapping(db: { query(sql: string, values?: unknown[]): Promise<unknown> }, guildId: string, key: string, roleId: string, actorId: string): Promise<void> {
  await db.query(`INSERT INTO warera_guilds(guild_id,config) VALUES($1,jsonb_build_object('roleMappings',jsonb_build_object($2::text,$3::text))) ON CONFLICT(guild_id) DO UPDATE SET config=jsonb_set(warera_guilds.config,'{roleMappings}',COALESCE(warera_guilds.config->'roleMappings','{}'::jsonb) || jsonb_build_object($2::text,$3::text),true),updated_at=now()`, [guildId, key, roleId]);
  await db.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'role_mapping_updated',$3)`, [guildId, actorId, { mappingKey: key, roleId }]);
}
export async function removeGuildRoleMapping(db: { query(sql: string, values?: unknown[]): Promise<unknown> }, guildId: string, key: string, actorId: string): Promise<void> {
  await db.query(`UPDATE warera_guilds SET config=jsonb_set(config,'{roleMappings}',COALESCE(config->'roleMappings','{}'::jsonb) - $2::text,true),updated_at=now() WHERE guild_id=$1`, [guildId, key]);
  await db.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$3,'role_mapping_removed',$2)`, [guildId, { mappingKey: key }, actorId]);
}

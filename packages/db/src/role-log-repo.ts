/** Channel logs (role changes, embassies): each is a position in the append-only audit trail, not a second copy of it. */
import { audit } from './audit.js';
import type { Db } from './db.js';

export type LogKind = 'roles' | 'embassies';
/** Column and audit names only; never user input. */
const LOGS = {
  roles: { channel: 'role_log_channel_id', after: 'role_log_after', changed: 'role_log.updated' },
  embassies: { channel: 'embassy_log_channel_id', after: 'embassy_log_after', changed: 'embassy_log.updated' },
} as const;
export const EMBASSY_LOG_ACTIONS = ['embassy.registered', 'embassy.updated', 'embassy.removed', 'embassy.authorized', 'embassy.revoked', 'embassy.revocation_failed'] as const;
export interface RoleLogSettings { enabled: boolean; channelId: string | null }
export interface RoleChange { id: string; userId: string; actorId: string | null; added: string[]; removed: string[] }

export async function getRoleLog(db: Db, guildId: string, kind: LogKind = 'roles'): Promise<RoleLogSettings> {
  const l = LOGS[kind];
  const r = (await db.query<{ c: string | null; on: boolean }>(`SELECT ${l.channel} AS c, ${l.after} IS NOT NULL AS "on" FROM guilds WHERE guild_id=$1`, [guildId])).rows[0];
  return { enabled: r?.on ?? false, channelId: r?.c ?? null };
}
/** Switching on starts from now (history is not replayed); off forgets the position. */
export async function setRoleLog(db: Db, a: { guildId: string; enabled: boolean; channelId: string | null; actor: string }, kind: LogKind = 'roles'): Promise<void> {
  const l = LOGS[kind];
  await db.query(
    `UPDATE guilds SET ${l.channel}=$3, updated_at=now(),
       ${l.after} = CASE WHEN $2::boolean THEN coalesce(${l.after}, (SELECT coalesce(max(id), 0) FROM audit_events WHERE guild_id=$1)) END
     WHERE guild_id=$1`, [a.guildId, a.enabled, a.channelId]);
  await audit(db, { guildId: a.guildId, actor: a.actor, action: l.changed, details: { enabled: a.enabled, channelId: a.channelId } });
}
export async function listRoleLogGuilds(db: Db, kind: LogKind = 'roles'): Promise<string[]> {
  return (await db.query<{ g: string }>(`SELECT guild_id AS g FROM guilds WHERE ${LOGS[kind].after} IS NOT NULL ORDER BY guild_id`)).rows.map((r) => r.g);
}
/** This server's changes not yet posted. `before` leaves the newest ones for later, so a row committed late is not skipped over. */
export async function pendingRoleChanges(db: Db, guildId: string, a: { before: Date; limit: number }): Promise<RoleChange[]> {
  const { rows } = await db.query<{ id: string; target: string; actor_discord_id: string | null; details: { added?: string[]; removed?: string[] } }>(
    `SELECT e.id::text AS id, e.target, e.actor_discord_id, e.details FROM audit_events e JOIN guilds g ON g.guild_id=e.guild_id
      WHERE e.guild_id=$1 AND e.action='sync.roles_changed' AND e.id > g.role_log_after AND e.created_at <= $2::timestamptz ORDER BY e.id LIMIT $3`, [guildId, a.before.toISOString(), a.limit]);
  return rows.map((r) => ({ id: String(r.id), userId: r.target, actorId: r.actor_discord_id, added: r.details.added ?? [], removed: r.details.removed ?? [] }));
}
export async function advanceRoleLog(db: Db, guildId: string, upTo: string, kind: LogKind = 'roles'): Promise<void> {
  const { after } = LOGS[kind];
  await db.query(`UPDATE guilds SET ${after}=$2::bigint WHERE guild_id=$1 AND ${after} < $2::bigint`, [guildId, upTo]);
}
export interface EmbassyEvent { id: string; action: (typeof EMBASSY_LOG_ACTIONS)[number]; target: string; actorId: string | null; details: { roleId?: string | null; channelId?: string | null; after?: { roleId?: string | null; channelId?: string | null } } }
export async function pendingEmbassyEvents(db: Db, guildId: string, a: { before: Date; limit: number }): Promise<EmbassyEvent[]> {
  const { rows } = await db.query<{ id: string; action: EmbassyEvent['action']; target: string; actor_discord_id: string | null; details: EmbassyEvent['details'] }>(
    `SELECT e.id::text AS id, e.action, e.target, e.actor_discord_id, e.details FROM audit_events e JOIN guilds g ON g.guild_id=e.guild_id
      WHERE e.guild_id=$1 AND e.action LIKE 'embassy.%' AND e.action = ANY($4::text[]) AND e.id > g.embassy_log_after AND e.created_at <= $2::timestamptz ORDER BY e.id LIMIT $3`,
    [guildId, a.before.toISOString(), a.limit, [...EMBASSY_LOG_ACTIONS]]);
  return rows.map((r) => ({ id: String(r.id), action: r.action, target: r.target, actorId: r.actor_discord_id, details: r.details }));
}

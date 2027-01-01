/** Role change log: a position in the append-only audit trail, not a second copy of it. */
import { audit } from './audit.js';
import type { Db } from './db.js';

export interface RoleLogSettings { enabled: boolean; channelId: string | null }
export interface RoleChange { id: string; userId: string; actorId: string | null; added: string[]; removed: string[] }

export async function getRoleLog(db: Db, guildId: string): Promise<RoleLogSettings> {
  const r = (await db.query<{ c: string | null; on: boolean }>('SELECT role_log_channel_id AS c, role_log_after IS NOT NULL AS "on" FROM guilds WHERE guild_id=$1', [guildId])).rows[0];
  return { enabled: r?.on ?? false, channelId: r?.c ?? null };
}
/** Switching on starts from now (history is not replayed); off forgets the position. */
export async function setRoleLog(db: Db, a: { guildId: string; enabled: boolean; channelId: string | null; actor: string }): Promise<void> {
  await db.query(
    `UPDATE guilds SET role_log_channel_id=$3, updated_at=now(),
       role_log_after = CASE WHEN $2::boolean THEN coalesce(role_log_after, (SELECT coalesce(max(id), 0) FROM audit_events WHERE guild_id=$1)) END
     WHERE guild_id=$1`, [a.guildId, a.enabled, a.channelId]);
  await audit(db, { guildId: a.guildId, actor: a.actor, action: 'role_log.updated', details: { enabled: a.enabled, channelId: a.channelId } });
}
export async function listRoleLogGuilds(db: Db): Promise<string[]> {
  return (await db.query<{ g: string }>('SELECT guild_id AS g FROM guilds WHERE role_log_after IS NOT NULL ORDER BY guild_id')).rows.map((r) => r.g);
}
/** This server's changes not yet posted. `before` leaves the newest ones for later, so a row committed late is not skipped over. */
export async function pendingRoleChanges(db: Db, guildId: string, a: { before: Date; limit: number }): Promise<RoleChange[]> {
  const { rows } = await db.query<{ id: string; target: string; actor_discord_id: string | null; details: { added?: string[]; removed?: string[] } }>(
    `SELECT e.id::text AS id, e.target, e.actor_discord_id, e.details FROM audit_events e JOIN guilds g ON g.guild_id=e.guild_id
      WHERE e.guild_id=$1 AND e.action='sync.roles_changed' AND e.id > g.role_log_after AND e.created_at <= $2::timestamptz ORDER BY e.id LIMIT $3`, [guildId, a.before.toISOString(), a.limit]);
  return rows.map((r) => ({ id: String(r.id), userId: r.target, actorId: r.actor_discord_id, added: r.details.added ?? [], removed: r.details.removed ?? [] }));
}
export async function advanceRoleLog(db: Db, guildId: string, upTo: string): Promise<void> {
  await db.query('UPDATE guilds SET role_log_after=$2::bigint WHERE guild_id=$1 AND role_log_after < $2::bigint', [guildId, upTo]);
}

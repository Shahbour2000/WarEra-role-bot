/**
 * Custom government positions <-> Discord roles (WarEra Stage 5b). Position identity and the vacancy rules live in @aon/core (custom-positions.ts);
 * this file is only persistence + the audit trail. A mapping is removed ONLY by an explicit administrator action; nothing here deletes anything automatically.
 */
import { customPositionKey, parseCustomPositionKey } from '@aon/core';
import { audit } from './audit.js';
import type { Db } from './db.js';
import { isKindAllowed } from '@aon/core';
import { roleIsRank } from './guild-repo.js';

const ROLE_ID = /^\d{5,25}$/;

export interface CustomPosition { id: string; guildId: string; title: string; label: string; key: string; discordRoleId: string; createdByBot: boolean; createdAt: string }
export type AddCustomPositionResult =
  | { ok: true; mappingId: string }
  | { ok: false; code: 'INVALID_POSITION' | 'DISCORD_ROLE_INVALID' | 'GUILD_NOT_FOUND' | 'KIND_NOT_ALLOWED' | 'ROLE_CONFLICT' | 'DUPLICATE' };

interface Row { id: string; guild_id: string; game_ref: string; display_label: string | null; discord_role_id: string; created_by_bot: boolean; created_at: Date | string }
const toPosition = (r: Row): CustomPosition => {
  const k = parseCustomPositionKey(r.game_ref);
  return { id: r.id, guildId: r.guild_id, title: k?.title ?? '', label: r.display_label ?? k?.label ?? r.game_ref, key: r.game_ref, discordRoleId: r.discord_role_id, createdByBot: r.created_by_bot, createdAt: new Date(r.created_at).toISOString() };
};

export async function listCustomPositions(db: Db, guildId: string): Promise<CustomPosition[]> {
  const { rows } = await db.query<Row>(`SELECT id, guild_id, game_ref, display_label, discord_role_id, created_by_bot, created_at FROM role_mappings WHERE guild_id=$1 AND kind='government_custom' ORDER BY game_ref, created_at`, [guildId]);
  return rows.map(toPosition);
}

export async function addCustomPosition(db: Db, a: { guildId: string; title: string; label: string; discordRoleId: string; createdByBot: boolean; actor: string | null }): Promise<AddCustomPositionResult> {
  const key = customPositionKey(a.title, a.label);
  if (!key) return { ok: false, code: 'INVALID_POSITION' };
  if (!ROLE_ID.test(a.discordRoleId)) return { ok: false, code: 'DISCORD_ROLE_INVALID' };
  return db.tx<AddCustomPositionResult>(async (t) => {
    const g = (await t.query<{ community_type: string }>('SELECT community_type FROM guilds WHERE guild_id=$1 FOR UPDATE', [a.guildId])).rows[0];
    if (!g) return { ok: false, code: 'GUILD_NOT_FOUND' };
    if (!isKindAllowed(g.community_type as never, 'government_custom')) return { ok: false, code: 'KIND_NOT_ALLOWED' };
    if ((await t.query(`SELECT 1 FROM role_mappings WHERE guild_id=$1 AND kind='government_custom' AND game_ref=$2`, [a.guildId, key])).rows.length) return { ok: false, code: 'DUPLICATE' };
    // a Discord role is exactly one thing: a rank role, or ONE mapped office/membership role (a custom position never shares its role with another mapping)
    if ((await t.query(`SELECT 1 FROM role_mappings WHERE guild_id=$1 AND discord_role_id=$2`, [a.guildId, a.discordRoleId])).rows.length) return { ok: false, code: 'ROLE_CONFLICT' };
    if (await roleIsRank(t, a.guildId, a.discordRoleId)) return { ok: false, code: 'ROLE_CONFLICT' };     // rank roles and the Unverified role are never office roles
    const display = a.label.replace(/\s+/g, ' ').trim();
    const ins = await t.query<{ id: string }>(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id, created_by_bot, display_label) VALUES ($1,'government_custom',$2,$3,$4,$5) RETURNING id`, [a.guildId, key, a.discordRoleId, a.createdByBot, display]);
    await t.query('DELETE FROM retired_rank_roles WHERE guild_id=$1 AND discord_role_id=$2', [a.guildId, a.discordRoleId]);
    await audit(t, { guildId: a.guildId, actor: a.actor, action: 'custom_position.added', target: key, details: { label: display, discordRoleId: a.discordRoleId, createdByBot: a.createdByBot } });
    return { ok: true, mappingId: (ins.rows[0] as { id: string }).id };
  });
}

/** The administrator points a saved position at its new label (same title, same Discord role). Also re-adopts it for the server's current country. */
export async function moveCustomPosition(db: Db, a: { guildId: string; mappingId: string; label: string; actor: string | null }): Promise<{ ok: true } | { ok: false; code: 'NOT_FOUND' | 'INVALID_POSITION' | 'DUPLICATE' }> {
  return db.tx<{ ok: true } | { ok: false; code: 'NOT_FOUND' | 'INVALID_POSITION' | 'DUPLICATE' }>(async (t) => {
    await t.query('SELECT 1 FROM guilds WHERE guild_id=$1 FOR UPDATE', [a.guildId]);
    const row = (await t.query<Row>(`SELECT id, guild_id, game_ref, display_label, discord_role_id, created_by_bot, created_at FROM role_mappings WHERE id=$1 AND guild_id=$2 AND kind='government_custom'`, [a.mappingId, a.guildId])).rows[0];
    if (!row) return { ok: false, code: 'NOT_FOUND' };
    const title = toPosition(row).title; const key = customPositionKey(title, a.label);
    if (!key) return { ok: false, code: 'INVALID_POSITION' };
    if ((await t.query(`SELECT 1 FROM role_mappings WHERE guild_id=$1 AND kind='government_custom' AND game_ref=$2 AND id<>$3`, [a.guildId, key, a.mappingId])).rows.length) return { ok: false, code: 'DUPLICATE' };
    const display = a.label.replace(/\s+/g, ' ').trim();
    await t.query(`UPDATE role_mappings SET game_ref=$2, display_label=$3, vacant_since=NULL, country_id=(SELECT country_id FROM guilds WHERE guild_id=$4) WHERE id=$1`, [a.mappingId, key, display, a.guildId]);
    await audit(t, { guildId: a.guildId, actor: a.actor, action: 'custom_position.moved', target: key, details: { from: row.game_ref, label: display, discordRoleId: row.discord_role_id } });
    return { ok: true };
  });
}

/** One mapping with the number of OTHER mappings (any kind) of the server that use the same Discord role — input of the role-deletion safety check. */
export async function getCustomPosition(db: Db, guildId: string, mappingId: string): Promise<{ position: CustomPosition; otherMappingsUsingRole: number } | null> {
  const row = (await db.query<Row>(`SELECT id, guild_id, game_ref, display_label, discord_role_id, created_by_bot, created_at FROM role_mappings WHERE id=$1 AND guild_id=$2 AND kind='government_custom'`, [mappingId, guildId])).rows[0];
  if (!row) return null;
  const others = (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM role_mappings WHERE guild_id=$1 AND discord_role_id=$2 AND id <> $3`, [guildId, row.discord_role_id, mappingId])).rows[0];
  const asRank = (await roleIsRank(db, guildId, row.discord_role_id)) ? 1 : 0;      // a rank role / the Unverified role also counts as "in use"
  return { position: toPosition(row), otherMappingsUsingRole: Number(others?.n ?? 0) + asRank };
}

/** Discord ids of the members whose roles the bot itself manages (active links) and whose managed set includes this role. */
export async function listManagedHolders(db: Db, guildId: string, discordRoleId: string): Promise<string[]> {
  const { rows } = await db.query<{ discord_user_id: string }>(`SELECT discord_user_id FROM account_links WHERE guild_id=$1 AND status IN ('verified','admin_linked') AND $2 = ANY(managed_role_ids)`, [guildId, discordRoleId]);
  return rows.map((r) => r.discord_user_id);
}

/** Explicit administrator action: the mapping is deleted, never anything else. The audit event records whether role deletion was requested/performed (see recordCustomRoleOutcome). */
export async function removeCustomPosition(db: Db, a: { guildId: string; mappingId: string; actor: string | null }): Promise<{ ok: true; position: CustomPosition } | { ok: false; code: 'NOT_FOUND' }> {
  return db.tx(async (t) => {
    const row = (await t.query<Row>(`DELETE FROM role_mappings WHERE id=$1 AND guild_id=$2 AND kind='government_custom' RETURNING id, guild_id, game_ref, display_label, discord_role_id, created_by_bot, created_at`, [a.mappingId, a.guildId])).rows[0];
    if (!row) return { ok: false as const, code: 'NOT_FOUND' as const };
    await audit(t, { guildId: a.guildId, actor: a.actor, action: 'custom_position.removed', target: row.game_ref, details: { label: row.display_label, discordRoleId: row.discord_role_id, createdByBot: row.created_by_bot } });
    return { ok: true as const, position: toPosition(row) };
  });
}

/** Audit of what happened to the Discord role after a mapping was removed (deleted, or kept and why). */
export async function recordCustomRoleOutcome(db: Db, a: { guildId: string; actor: string | null; key: string; discordRoleId: string; outcome: 'role_deleted' | 'role_kept' | 'role_delete_failed'; reason?: string; detail?: string[] }): Promise<void> {
  await audit(db, { guildId: a.guildId, actor: a.actor, action: `custom_position.${a.outcome}`, target: a.key, details: { discordRoleId: a.discordRoleId, ...(a.reason ? { reason: a.reason } : {}), ...(a.detail ? { detail: a.detail } : {}) } });
}

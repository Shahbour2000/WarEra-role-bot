import { describe, expect, it } from 'vitest';
import {
  addCustomPosition, addRoleMapping, getCustomPosition, listCustomPositions, listManagedHolders, recordCustomRoleOutcome, removeCustomPosition, type Db,
} from '../src/index.js';
import { addGuild, freshDb, rejects } from './helpers.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // custom government positions are a WarEra feature (off for the Age of Nations default)

const G = '100000000000000001', G2 = '100000000000000002';
const R1 = '300000000000000001', R2 = '300000000000000002', R3 = '300000000000000003';
const U1 = '200000000000000001', U2 = '200000000000000002', U3 = '200000000000000003', U4 = '200000000000000004';
const add = (db: Db, o: Partial<Parameters<typeof addCustomPosition>[1]> = {}) =>
  addCustomPosition(db, { guildId: G, title: 'minOfDefense', label: 'Minister of Sports', discordRoleId: R1, createdByBot: false, actor: 'admin-1', ...o });
const events = async (db: Db, guild = G) => (await db.query<{ actor_discord_id: string | null; action: string; target: string; details: any }>(
  `SELECT actor_discord_id, action, target, details FROM audit_events WHERE guild_id=$1 AND action LIKE 'custom_position.%' ORDER BY id`, [guild])).rows;
const mappingCount = async (db: Db) => Number((await db.query<{ n: string }>('SELECT count(*)::text AS n FROM role_mappings')).rows[0]!.n);
async function world() { const db = await freshDb(); await addGuild(db, G); return db; }

describe('addCustomPosition', () => {
  it('stores the normalized key, the label as typed (spacing collapsed), the created_by_bot flag, and audits it', async () => {
    const db = await world();
    const r = await add(db, { label: '  Minister   of Sports ', createdByBot: true });
    expect(r).toMatchObject({ ok: true }); if (!r.ok) throw new Error('unreachable');
    const row = (await db.query<{ kind: string; game_ref: string; display_label: string; created_by_bot: boolean; discord_role_id: string }>(
      'SELECT kind, game_ref, display_label, created_by_bot, discord_role_id FROM role_mappings WHERE id=$1', [r.mappingId])).rows[0];
    expect(row).toEqual({ kind: 'government_custom', game_ref: 'minOfDefense|minister of sports', display_label: 'Minister of Sports', created_by_bot: true, discord_role_id: R1 });
    expect(await events(db)).toEqual([{ actor_discord_id: 'admin-1', action: 'custom_position.added', target: 'minOfDefense|minister of sports', details: { label: 'Minister of Sports', discordRoleId: R1, createdByBot: true } }]);
  });
  it('is allowed on a country server too', async () => {
    const db = await world(); await db.query(`UPDATE guilds SET community_type='country' WHERE guild_id=$1`, [G]);
    expect(await add(db)).toMatchObject({ ok: true });
  });
  it('rejects an unknown title, an empty label and a label over 60 characters (INVALID_POSITION) and writes nothing', async () => {
    const db = await world();
    for (const a of [{ title: 'president' }, { title: 'nope' }, { label: '   ' }, { label: 'x'.repeat(61) }]) expect(await add(db, a)).toEqual({ ok: false, code: 'INVALID_POSITION' });
    expect(await add(db, { label: 'x'.repeat(60) })).toMatchObject({ ok: true });      // the limit itself is allowed
    expect(await mappingCount(db)).toBe(1);
  });
  it('rejects a malformed Discord role id (DISCORD_ROLE_INVALID)', async () => {
    const db = await world();
    for (const id of ['', 'abc', '123', '12345678901234567890123456']) expect(await add(db, { discordRoleId: id })).toEqual({ ok: false, code: 'DISCORD_ROLE_INVALID' });
    expect(await mappingCount(db)).toBe(0);
  });
  it('unknown server => GUILD_NOT_FOUND; party / unit servers => KIND_NOT_ALLOWED', async () => {
    const db = await world();
    expect(await add(db, { guildId: 'nope' })).toEqual({ ok: false, code: 'GUILD_NOT_FOUND' });
    for (const t of ['party', 'military_unit']) {
      await db.query('UPDATE guilds SET community_type=$2 WHERE guild_id=$1', [G, t]);
      expect(await add(db)).toEqual({ ok: false, code: 'KIND_NOT_ALLOWED' });
    }
    expect(await mappingCount(db)).toBe(0);
  });
  it('the same position (case / spacing differences) is a DUPLICATE; the same label under ANOTHER title is a different position', async () => {
    const db = await world();
    expect(await add(db)).toMatchObject({ ok: true });
    expect(await add(db, { label: 'MINISTER  of sports', discordRoleId: R2 })).toEqual({ ok: false, code: 'DUPLICATE' });
    expect(await add(db, { title: 'advisor', discordRoleId: R2 })).toMatchObject({ ok: true });
    expect(await mappingCount(db)).toBe(2);
  });
  it('ROLE_CONFLICT: the Discord role may not be used by another custom position, another mapping, a rank role or the Unverified role', async () => {
    const db = await world();
    expect(await add(db)).toMatchObject({ ok: true });
    expect(await add(db, { label: 'Other', discordRoleId: R1 })).toEqual({ ok: false, code: 'ROLE_CONFLICT' });       // another custom position
    expect(await addRoleMapping(db, { guildId: G, kind: 'government_role', gameRef: 'minOfEconomy', discordRoleId: R2, actor: null })).toMatchObject({ ok: true });
    expect(await add(db, { label: 'Third', discordRoleId: R2 })).toEqual({ ok: false, code: 'ROLE_CONFLICT' });       // a standard mapping
    await db.query(`INSERT INTO military_ranks (guild_id, key, rank_order, name_en, name_ar, min_damage, discord_role_id) VALUES ($1,'r1',1,'R1','ر١',10,$2)`, [G, R3]);
    expect(await add(db, { label: 'Fourth', discordRoleId: R3 })).toEqual({ ok: false, code: 'ROLE_CONFLICT' });      // a rank role
    const R4 = '300000000000000004';
    await db.query(`UPDATE guilds SET unverified_role_enabled=true, unverified_role_id=$2 WHERE guild_id=$1`, [G, R4]);
    expect(await add(db, { label: 'Fifth', discordRoleId: R4 })).toEqual({ ok: false, code: 'ROLE_CONFLICT' });      // the Unverified role
    expect(await mappingCount(db)).toBe(2);
    expect((await events(db)).map((e) => e.action)).toEqual(['custom_position.added']);                                // refusals leave no audit noise
  });
  it('removes the role from retired_rank_roles when it becomes an office role', async () => {
    const db = await world();
    await db.query('INSERT INTO retired_rank_roles (guild_id, discord_role_id) VALUES ($1,$2)', [G, R1]);
    expect(await add(db)).toMatchObject({ ok: true });
    expect((await db.query('SELECT 1 FROM retired_rank_roles WHERE guild_id=$1', [G])).rows.length).toBe(0);
  });
  it('a failed add leaves the role retired list untouched (all-or-nothing)', async () => {
    const db = await world();
    await db.query('INSERT INTO retired_rank_roles (guild_id, discord_role_id) VALUES ($1,$2)', [G, R1]);
    expect(await add(db, { title: 'nope' })).toEqual({ ok: false, code: 'INVALID_POSITION' });
    expect((await db.query('SELECT 1 FROM retired_rank_roles WHERE guild_id=$1', [G])).rows.length).toBe(1);
  });
});

describe('listCustomPositions / getCustomPosition', () => {
  it('lists only custom mappings of that server, with the display label, title and flag', async () => {
    const db = await world(); await addGuild(db, G2);
    await add(db, { label: 'Zeta', discordRoleId: R1 }); await add(db, { title: 'advisor', label: 'Alpha  Two', discordRoleId: R2, createdByBot: true });
    await addRoleMapping(db, { guildId: G, kind: 'government_role', gameRef: 'minOfEconomy', discordRoleId: R3, actor: null });
    await add(db, { guildId: G2, label: 'Elsewhere', discordRoleId: R1 });
    const l = await listCustomPositions(db, G);
    expect(l.map((p) => [p.title, p.label, p.createdByBot, p.discordRoleId])).toEqual([['advisor', 'Alpha Two', true, R2], ['minOfDefense', 'Zeta', false, R1]]);
    expect(l[0]!.key).toBe('advisor|alpha two');
    expect(await listCustomPositions(db, 'nope')).toEqual([]);
  });
  it('getCustomPosition: counts other uses of the role, is guild-scoped and ignores non-custom mappings', async () => {
    const db = await world(); await addGuild(db, G2);
    const a = await add(db); if (!a.ok) throw new Error('x');
    expect(await getCustomPosition(db, G, a.mappingId)).toMatchObject({ otherMappingsUsingRole: 0, position: { label: 'Minister of Sports', createdByBot: false } });
    expect(await getCustomPosition(db, G2, a.mappingId)).toBeNull();
    const std = await addRoleMapping(db, { guildId: G, kind: 'government_role', gameRef: 'minOfEconomy', discordRoleId: R2, actor: null }); if (!std.ok) throw new Error('x');
    const stdId = (await db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_role'`)).rows[0]!.id;
    expect(await getCustomPosition(db, G, stdId)).toBeNull();
    // defence in depth: the database itself refuses a rank role that reuses a mapped role, so the count cannot be fooled afterwards
    await rejects(db.query(`INSERT INTO military_ranks (guild_id, key, rank_order, name_en, name_ar, min_damage, discord_role_id) VALUES ($1,'r1',1,'R1','ر١',10,$2)`, [G, R1]), /already used/i);
    expect(await getCustomPosition(db, G, a.mappingId)).toMatchObject({ otherMappingsUsingRole: 0 });
  });
});

describe('listManagedHolders', () => {
  it('returns only members with an ACTIVE link whose managed set includes the role', async () => {
    const db = await world(); await addGuild(db, G2);
    const ins = (g: string, u: string, p: string, status: string, roles: string[]) => db.query(
      `INSERT INTO account_links (guild_id, discord_user_id, player_id, status, method, managed_role_ids) VALUES ($1,$2,$3,$4,'self_claim',$5)`, [g, u, p, status, roles]);
    await ins(G, U1, 'p1', 'verified', [R1, R2]); await ins(G, U2, 'p2', 'admin_linked', [R1]); await ins(G, U3, 'p3', 'verified', [R2]);
    await ins(G, U4, 'p4', 'unlinked', [R1]); await ins(G, '200000000000000005', 'p5', 'pending', [R1]); await ins(G2, '200000000000000006', 'p6', 'verified', [R1]);
    expect((await listManagedHolders(db, G, R1)).sort()).toEqual([U1, U2]);
    expect(await listManagedHolders(db, G, '399999999999999999')).toEqual([]);
  });
});

describe('removeCustomPosition (manual) / recordCustomRoleOutcome', () => {
  it('deletes ONLY the mapping, audits it, and the role id stays free for other use', async () => {
    const db = await world(); const a = await add(db, { createdByBot: true }); if (!a.ok) throw new Error('x');
    const r = await removeCustomPosition(db, { guildId: G, mappingId: a.mappingId, actor: 'admin-2' });
    expect(r).toMatchObject({ ok: true, position: { key: 'minOfDefense|minister of sports', createdByBot: true, discordRoleId: R1 } });
    expect(await mappingCount(db)).toBe(0);
    expect((await events(db)).at(-1)).toEqual({ actor_discord_id: 'admin-2', action: 'custom_position.removed', target: 'minOfDefense|minister of sports', details: { label: 'Minister of Sports', discordRoleId: R1, createdByBot: true } });
    expect(await add(db)).toMatchObject({ ok: true });                                                            // re-adding works (no leftovers)
  });
  it('another server, an unknown id and a NON-custom mapping all give NOT_FOUND and delete nothing', async () => {
    const db = await world(); await addGuild(db, G2);
    const a = await add(db); if (!a.ok) throw new Error('x');
    await addRoleMapping(db, { guildId: G, kind: 'government_role', gameRef: 'minOfEconomy', discordRoleId: R2, actor: null });
    const stdId = (await db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_role'`)).rows[0]!.id;
    expect(await removeCustomPosition(db, { guildId: G2, mappingId: a.mappingId, actor: null })).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await removeCustomPosition(db, { guildId: G, mappingId: '00000000-0000-0000-0000-000000000000', actor: null })).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await removeCustomPosition(db, { guildId: G, mappingId: stdId, actor: null })).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await mappingCount(db)).toBe(2);
    expect((await events(db)).map((e) => e.action)).toEqual(['custom_position.added']);
  });
  it('recordCustomRoleOutcome writes role_deleted / role_kept / role_delete_failed with reason and detail', async () => {
    const db = await world();
    await recordCustomRoleOutcome(db, { guildId: G, actor: 'a', key: 'advisor|x', discordRoleId: R1, outcome: 'role_deleted' });
    await recordCustomRoleOutcome(db, { guildId: G, actor: 'a', key: 'advisor|x', discordRoleId: R1, outcome: 'role_kept', reason: 'unmanaged_members', detail: ['1', '2'] });
    await recordCustomRoleOutcome(db, { guildId: G, actor: null, key: 'advisor|x', discordRoleId: R1, outcome: 'role_delete_failed', reason: 'http_403' });
    expect(await events(db)).toEqual([
      { actor_discord_id: 'a', action: 'custom_position.role_deleted', target: 'advisor|x', details: { discordRoleId: R1 } },
      { actor_discord_id: 'a', action: 'custom_position.role_kept', target: 'advisor|x', details: { discordRoleId: R1, reason: 'unmanaged_members', detail: ['1', '2'] } },
      { actor_discord_id: null, action: 'custom_position.role_delete_failed', target: 'advisor|x', details: { discordRoleId: R1, reason: 'http_403' } },
    ]);
  });
});

describe('generic mapping API and migration 0020 constraints', () => {
  it("the generic addRoleMapping refuses 'government_custom' (USE_DEDICATED) and writes nothing", async () => {
    const db = await world();
    expect(await addRoleMapping(db, { guildId: G, kind: 'government_custom', gameRef: 'advisor|x', discordRoleId: R1, actor: null })).toEqual({ ok: false, code: 'USE_DEDICATED' });
    expect(await mappingCount(db)).toBe(0);
  });
  it('existing kinds still work and default to created_by_bot=false / display_label NULL', async () => {
    const db = await world();
    expect(await addRoleMapping(db, { guildId: G, kind: 'government_role', gameRef: 'minOfDefense', discordRoleId: R1, actor: null })).toMatchObject({ ok: true });
    expect((await db.query(`SELECT created_by_bot, display_label FROM role_mappings`)).rows).toEqual([{ created_by_bot: false, display_label: null }]);
  });
  it('the database itself rejects: a malformed custom ref, created_by_bot on a non-custom kind, a second mapping of the same position', async () => {
    const db = await world();
    await rejects(db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,'government_custom','nobar',$2)`, [G, R1]), /role_mappings_custom_ref|check/i);
    await rejects(db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id, created_by_bot) VALUES ($1,'government_role','minOfDefense',$2,true)`, [G, R1]), /role_mappings_bot_created_only_custom|check/i);
    await db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,'government_custom','advisor|x',$2)`, [G, R1]);
    await rejects(db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,'government_custom','advisor|x',$2)`, [G, R2]), /role_mappings_one_per_custom_position|unique|duplicate/i);
  });
});

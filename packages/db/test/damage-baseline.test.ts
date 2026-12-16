import { describe, expect, it } from 'vitest';
import { acceptDamageBaseline, hasRecentAudit, listActiveLinks, recordLinkSync } from '../src/index.js';
import { addGuild, freshDb } from './helpers.js';

const G = '100000000000000001'; const U = '200000000000000001';
async function linked(db: Awaited<ReturnType<typeof freshDb>>, damage: number | null) {
  await addGuild(db, G);
  await db.query(`INSERT INTO account_links (guild_id, discord_user_id, player_id, player_username, status, method, last_damage, rank_below_since) VALUES ($1,$2,'6a5c1e58e6be3b582b0baf3e','P','verified','self_claim',$3,'2026-12-01T00:00:00Z')`, [G, U, damage]);
}

describe('acceptDamageBaseline (explicit admin action)', () => {
  it('clears the stored baseline and the demotion clock, and writes an audit event with the previous value', async () => {
    const db = await freshDb(); await linked(db, 63_688_974);
    expect(await acceptDamageBaseline(db, { guildId: G, discordUserId: U, actorId: 'admin-1' })).toEqual({ ok: true, playerId: '6a5c1e58e6be3b582b0baf3e', previous: 63_688_974 });
    const l = (await listActiveLinks(db, G))[0]!; expect(l.lastDamage).toBeNull(); expect(l.rankBelowSince).toBeNull();
    const ev = (await db.query<{ actor_discord_id: string; action: string; target: string; details: any }>(`SELECT actor_discord_id, action, target, details FROM audit_events WHERE guild_id=$1`, [G])).rows;
    expect(ev).toEqual([{ actor_discord_id: 'admin-1', action: 'link.damage_baseline_accepted', target: U, details: { playerId: '6a5c1e58e6be3b582b0baf3e', previousDamage: 63_688_974 } }]);
  });
  it('the next sync then stores the (lower) current value as the new baseline', async () => {
    const db = await freshDb(); await linked(db, 63_688_974);
    await acceptDamageBaseline(db, { guildId: G, discordUserId: U, actorId: 'a' });
    const l = (await listActiveLinks(db, G))[0]!;
    await recordLinkSync(db, { linkId: l.id, guildId: G, damage: 1_000, managedRoleIds: [], rankBelowSince: null });
    expect((await listActiveLinks(db, G))[0]!.lastDamage).toBe(1_000);
  });
  it('unknown / unlinked member => NOT_FOUND and nothing is written', async () => {
    const db = await freshDb(); await linked(db, 5);
    expect(await acceptDamageBaseline(db, { guildId: G, discordUserId: 'nobody', actorId: 'a' })).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await acceptDamageBaseline(db, { guildId: 'other-guild', discordUserId: U, actorId: 'a' })).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect((await db.query('SELECT 1 FROM audit_events')).rows.length).toBe(0); expect((await listActiveLinks(db, G))[0]!.lastDamage).toBe(5);
  });
  it('a pending (unverified) link cannot be reset', async () => {
    const db = await freshDb(); await addGuild(db, G);
    await db.query(`INSERT INTO account_links (guild_id, discord_user_id, player_id, status, method, last_damage) VALUES ($1,$2,'p','pending','self_claim',7)`, [G, U]);
    expect(await acceptDamageBaseline(db, { guildId: G, discordUserId: U, actorId: 'a' })).toEqual({ ok: false, code: 'NOT_FOUND' });
  });
  it('a member with no stored baseline is accepted too (previous null)', async () => {
    const db = await freshDb(); await linked(db, null); expect(await acceptDamageBaseline(db, { guildId: G, discordUserId: U, actorId: 'a' })).toMatchObject({ ok: true, previous: null });
  });
});

describe('hasRecentAudit', () => {
  it('finds an event of the same action+target since a time; not other targets/actions/older', async () => {
    const db = await freshDb(); await linked(db, 5); await acceptDamageBaseline(db, { guildId: G, discordUserId: U, actorId: 'a' });
    const ago = (ms: number) => new Date(Date.now() - ms);
    expect(await hasRecentAudit(db, { guildId: G, action: 'link.damage_baseline_accepted', target: U, since: ago(60_000) })).toBe(true);
    expect(await hasRecentAudit(db, { guildId: G, action: 'link.damage_baseline_accepted', target: 'x', since: ago(60_000) })).toBe(false);
    expect(await hasRecentAudit(db, { guildId: G, action: 'other', target: U, since: ago(60_000) })).toBe(false);
    expect(await hasRecentAudit(db, { guildId: G, action: 'link.damage_baseline_accepted', target: U, since: new Date(Date.now() + 60_000) })).toBe(false);
  });
});

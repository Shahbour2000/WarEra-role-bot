import { describe, expect, it } from 'vitest';
import { forceLink } from '@aon/db';
import { ADMIN, SEND_ONLY, get, guildInfo, login, makeApp, mut } from './harness.js';

const G1 = '100000001', G2 = '100000002';
const D = { ann: '300000000000000001', bob: '300000000000000002' };
async function ctx(deps: Record<string, unknown> = {}) {
  const c = await makeApp({ deps: deps as never }); const l = await login(c, '42', [guildInfo(G1, ADMIN), guildInfo(G2, SEND_ONLY)]); const viewer = await login(c, '77', [guildInfo(G1, SEND_ONLY)]);
  await forceLink(c.db, { guildId: G1, adminId: 'x', discordUserId: D.ann, playerId: '6a5c1e58e6be3b582b0baf3e', username: 'Ann' });
  await c.db.query(`UPDATE account_links SET last_damage=63688974, rank_below_since=now() WHERE guild_id=$1 AND discord_user_id=$2`, [G1, D.ann]);
  return { c, l, viewer };
}
const path = (g: string, u: string) => `/api/guilds/${g}/players/${u}/damage-baseline`;

describe('POST damage-baseline (explicit, audited admin action)', () => {
  it('clears the baseline, answers with the previous value, writes ONE audit event naming the admin', async () => {
    const { c, l } = await ctx(); const r = await mut(c, l, 'POST', path(G1, D.ann));
    expect(r.statusCode).toBe(200); expect(r.json()).toEqual({ ok: true, previous: 63688974 });
    expect((await c.db.query(`SELECT last_damage, rank_below_since FROM account_links WHERE discord_user_id=$1`, [D.ann])).rows[0]).toEqual({ last_damage: null, rank_below_since: null });
    const ev = (await c.db.query(`SELECT actor_discord_id, target, details FROM audit_events WHERE action='link.damage_baseline_accepted'`)).rows;
    expect(ev).toEqual([{ actor_discord_id: '42', target: D.ann, details: { playerId: '6a5c1e58e6be3b582b0baf3e', previousDamage: 63688974 } }]);
  });
  it('needs write permission on THIS server; viewers and other servers are refused and nothing changes', async () => {
    const { c, l, viewer } = await ctx();
    expect((await mut(c, viewer, 'POST', path(G1, D.ann))).statusCode).toBe(403); expect((await mut(c, l, 'POST', path(G2, D.ann))).statusCode).toBe(403);
    expect((await c.db.query(`SELECT last_damage FROM account_links WHERE discord_user_id=$1`, [D.ann])).rows[0]).toEqual({ last_damage: 63688974 });
    expect((await c.db.query(`SELECT 1 FROM audit_events WHERE action='link.damage_baseline_accepted'`)).rows).toHaveLength(0);
  });
  it('unlinked member => 404; malformed id => 400; no session => 401', async () => {
    const { c, l } = await ctx();
    expect((await mut(c, l, 'POST', path(G1, D.bob))).statusCode).toBe(404); expect((await mut(c, l, 'POST', path(G1, 'not-a-number'))).statusCode).toBe(400);
    expect((await c.app.inject({ method: 'POST', url: path(G1, D.ann) })).statusCode).toBe(401);
  });
  it('explain exposes `notes` so the dashboard can offer the button only when the engine reported a regression', async () => {
    const { c, l } = await ctx({ explainUser: async () => ({ outcome: 'unchanged', added: [], removed: [], blocked: [], skipped: [], lookups: { damage: 'incomplete' }, notes: ['damage_regression'], preview: { add: [], remove: [], evaluations: [] } }) });
    expect(((await get(c, l, `/api/guilds/${G1}/players/${D.ann}/explain`)).json() as { notes: string[] }).notes).toEqual(['damage_regression']);
  });
});

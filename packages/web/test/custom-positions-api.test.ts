import { describe, expect, it } from 'vitest';
import type { Fetched } from '@aon/core';
import { ADMIN, SEND_ONLY, get, guildInfo, login, makeApp, mut, role } from './harness.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

const G1 = '100000001', G2 = '100000002';
const R = { a: '400000000000000001', b: '400000000000000002', made: '400000000000000009', sys: '400000000000000003' };
const D = { ann: '300000000000000001', bob: '300000000000000002' };
const base = `/api/guilds/${G1}/custom-positions`;
const body = (o: Record<string, unknown> = {}) => ({ title: 'minOfDefense', label: 'Minister of Sports', discordRoleId: R.a, ...o });

type Fail = { ok: false; reason: string; status: number | null };
async function ctx() {
  const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN), guildInfo(G2, SEND_ONLY)]); const viewer = await login(c, '77', [guildInfo(G1, SEND_ONLY)]);
  c.bot.roles.set(G1, [role(R.a, 3), role(R.b, 4), role(R.sys, 2, { managed: true }), role(G1, 0)]); c.bot.top.set(G1, 100);
  const x = { created: [] as string[], deleted: [] as string[], createResult: null as null | Fail, deleteResult: null as null | Fail, members: { status: 'ok', data: [] as string[] } as Fetched<string[]>, listCalls: 0 };
  Object.assign(c.bot, {
    async createRole(g: string, a: { name: string }) { x.created.push(`${g}:${a.name}`); if (x.createResult) return x.createResult; const r = role(x.created.length === 1 ? R.made : `40000000000000010${x.created.length}`, 5, { name: a.name }); c.bot.roles.set(g, [...(c.bot.roles.get(g) ?? []), r]); return { ok: true, role: r }; },
    async deleteRole(g: string, id: string) { x.deleted.push(`${g}:${id}`); return x.deleteResult ?? { ok: true, alreadyGone: false }; },
    async listRoleMemberIds() { x.listCalls++; return x.members; },
  });
  return { c, l, viewer, x };
}
const audits = async (c: Awaited<ReturnType<typeof ctx>>['c']) => (await c.db.query<{ actor_discord_id: string; action: string; target: string; details: any }>(
  `SELECT actor_discord_id, action, target, details FROM audit_events WHERE action LIKE 'custom_position.%' ORDER BY id`)).rows;
const rows = async (c: Awaited<ReturnType<typeof ctx>>['c']) => (await c.db.query(`SELECT 1 FROM role_mappings WHERE kind='government_custom'`)).rows.length;

describe('GET custom-positions', () => {
  it('lists the positions, the 7 standard titles and what the bot can do', async () => {
    const { c, l } = await ctx(); const r = await get(c, l, base); expect(r.statusCode).toBe(200);
    const j = r.json() as any; expect(j.positions).toEqual([]); expect(j.titles).toHaveLength(7); expect(j.titles).toContain('chiefOfStaff'); expect(j).toMatchObject({ labelMax: 60, allowed: true, canCreateRole: true, canDeleteRole: true });
  });
  it('reports canCreateRole / canDeleteRole = false when the bot client has no write calls; viewers are refused; no session => 401', async () => {
    const { c, l, viewer } = await ctx(); delete (c.bot as any).createRole; delete (c.bot as any).deleteRole;
    expect((await get(c, l, base)).json()).toMatchObject({ canCreateRole: false, canDeleteRole: false });
    expect((await get(c, viewer, base)).statusCode).toBe(403);                       // reading the settings needs the same access as the other settings endpoints
    expect((await c.app.inject({ method: 'GET', url: base })).statusCode).toBe(401);
  });
});

describe('POST custom-positions', () => {
  it('maps an EXISTING role: stored, audited with the admin, no role is created in Discord', async () => {
    const { c, l, x } = await ctx(); const r = await mut(c, l, 'POST', base, body({ label: '  Minister   of Sports ' }));
    expect(r.statusCode).toBe(200); const j = r.json() as any;
    expect(j.positions).toMatchObject([{ title: 'minOfDefense', label: 'Minister of Sports', discordRoleId: R.a, createdByBot: false }]); expect(j.roleCreated).toBe(false);
    expect(x.created).toEqual([]);
    expect(await audits(c)).toMatchObject([{ actor_discord_id: '42', action: 'custom_position.added', target: 'minOfDefense|minister of sports' }]);
  });
  it('createRole: true => the bot creates the role (named like the label) and records created_by_bot', async () => {
    const { c, l, x } = await ctx(); const r = await mut(c, l, 'POST', base, { title: 'advisor', label: 'Sports Advisor', createRole: true });
    expect(r.statusCode).toBe(200); expect(x.created).toEqual([`${G1}:Sports Advisor`]);
    expect(r.json()).toMatchObject({ roleCreated: true, positions: [{ title: 'advisor', discordRoleId: R.made, createdByBot: true }] });
    const named = await mut(c, l, 'POST', base, { title: 'chiefOfStaff', label: 'Chief', createRole: true, roleName: 'My custom name' }); expect(named.statusCode).toBe(200); expect(x.created.at(-1)).toBe(`${G1}:My custom name`);
  });
  it('rejects bad input with 422 and touches nothing (no Discord call, no row)', async () => {
    const { c, l, x } = await ctx();
    for (const b of [body({ title: 'president' }), body({ label: '   ' }), body({ label: 'x'.repeat(61) }), body({ discordRoleId: 'abc' }), { title: 'advisor', label: 'x' }, body({ createRole: true }), body({ extra: 1 })]) {
      expect((await mut(c, l, 'POST', base, b)).statusCode).toBe(422);
    }
    expect(x.created).toEqual([]); expect(await rows(c)).toBe(0);
  });
  it('needs write permission on THIS server; viewers / other servers are refused', async () => {
    const { c, l, viewer, x } = await ctx();
    expect((await mut(c, viewer, 'POST', base, body())).statusCode).toBe(403); expect((await mut(c, l, 'POST', `/api/guilds/${G2}/custom-positions`, body())).statusCode).toBe(403);
    expect((await mut(c, viewer, 'POST', base, { title: 'advisor', label: 'x', createRole: true })).statusCode).toBe(403);
    expect(x.created).toEqual([]); expect(await rows(c)).toBe(0);
  });
  it('a DUPLICATE is refused BEFORE a role is created in Discord (case / spacing insensitive)', async () => {
    const { c, l, x } = await ctx(); await mut(c, l, 'POST', base, body());
    const r = await mut(c, l, 'POST', base, { title: 'minOfDefense', label: 'MINISTER of  sports', createRole: true });
    expect(r.statusCode).toBe(409); expect(r.json()).toMatchObject({ error: 'duplicate' }); expect(x.created).toEqual([]); expect(await rows(c)).toBe(1);
  });
  it('an unknown role, @everyone and a managed (integration) role are role_invalid', async () => {
    const { c, l } = await ctx();
    for (const id of ['499999999999999999', G1, R.sys]) { const r = await mut(c, l, 'POST', base, body({ discordRoleId: id })); expect([r.statusCode, (r.json() as any).error]).toEqual([422, 'role_invalid']); }
    expect(await rows(c)).toBe(0);
  });
  it('a role already used by another custom position is a 409 role_conflict', async () => {
    const { c, l } = await ctx(); await mut(c, l, 'POST', base, body());
    const r = await mut(c, l, 'POST', base, body({ label: 'Other' })); expect([r.statusCode, (r.json() as any).error]).toEqual([409, 'role_conflict']); expect(await rows(c)).toBe(1);
  });
  it('Discord refusing the role creation => 502 / 429 and NO mapping; creation unavailable => 503', async () => {
    const { c, l, x } = await ctx();
    x.createResult = { ok: false, reason: 'bot_no_access', status: 403 }; const a = await mut(c, l, 'POST', base, { title: 'advisor', label: 'A', createRole: true });
    expect([a.statusCode, (a.json() as any).error]).toEqual([502, 'role_create_bot_no_access']);
    x.createResult = { ok: false, reason: 'rate_limited', status: 429 }; expect((await mut(c, l, 'POST', base, { title: 'advisor', label: 'A', createRole: true })).statusCode).toBe(429);
    expect(await rows(c)).toBe(0);
    delete (c.bot as any).createRole; expect((await mut(c, l, 'POST', base, { title: 'advisor', label: 'A', createRole: true })).statusCode).toBe(503);
  });
  it('if the database then refuses the mapping, the role the bot JUST created is taken back (and audited)', async () => {
    const { c, l, x } = await ctx();
    // the "new" role id is already used by another mapping => ROLE_CONFLICT after creation
    await c.db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,'government_role','minOfEconomy',$2)`, [G1, R.made]);
    const r = await mut(c, l, 'POST', base, { title: 'advisor', label: 'A', createRole: true });
    expect([r.statusCode, (r.json() as any).error]).toEqual([409, 'role_conflict']);
    expect(x.deleted).toEqual([`${G1}:${R.made}`]); expect(await rows(c)).toBe(0);
    expect(await audits(c)).toMatchObject([{ action: 'custom_position.role_deleted', details: { discordRoleId: R.made } }]);
  });
  it('is refused on a party server (kind not allowed) before anything happens', async () => {
    const { c, l, x } = await ctx(); await c.db.query(`UPDATE guilds SET community_type='party' WHERE guild_id=$1`, [G1]);
    const r = await mut(c, l, 'POST', base, { title: 'advisor', label: 'A', createRole: true }); expect([r.statusCode, (r.json() as any).error]).toEqual([422, 'kind_not_allowed_for_type']);
    expect(x.created).toEqual([]); expect((await get(c, l, base)).json()).toMatchObject({ allowed: false });
  });
});

describe('CSRF protection (write endpoints)', () => {
  it('POST and DELETE without the CSRF token / origin are refused with 403 csrf and change nothing', async () => {
    const { c, l, x } = await ctx(); await mut(c, l, 'POST', base, body()); const id = (await c.db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_custom'`)).rows[0]!.id;
    const post = await c.app.inject({ method: 'POST', url: base, cookies: l.cookies, payload: { title: 'advisor', label: 'A', createRole: true } });
    const del = await c.app.inject({ method: 'DELETE', url: `${base}/${id}?deleteRole=1`, cookies: l.cookies });
    expect([post.statusCode, (post.json() as any).error, del.statusCode, (del.json() as any).error]).toEqual([403, 'csrf', 403, 'csrf']);
    expect(x.created).toEqual([]); expect(x.deleted).toEqual([]); expect(await rows(c)).toBe(1);
  });
});

describe('generic mapping endpoints leave custom positions to their own endpoint', () => {
  it('the list hides them, creating one through the generic endpoint is refused, deleting one through it is refused', async () => {
    const { c, l } = await ctx(); await mut(c, l, 'POST', base, body());
    expect(((await get(c, l, `/api/guilds/${G1}/mappings`)).json() as any).mappings.some((m: any) => m.kind === 'government_custom')).toBe(false);
    const g = await mut(c, l, 'POST', `/api/guilds/${G1}/mappings`, { kind: 'government_custom', gameRef: 'advisor|x', discordRoleId: R.b }); expect(g.statusCode).toBe(422); expect(await rows(c)).toBe(1);
    const id = (await c.db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_custom'`)).rows[0]!.id;
    const d = await mut(c, l, 'DELETE', `/api/guilds/${G1}/mappings/${id}`); expect([d.statusCode, (d.json() as any).error]).toEqual([422, 'use_dedicated_endpoint']); expect(await rows(c)).toBe(1);
  });
});

describe('DELETE custom-positions/:id', () => {
  const idOf = async (c: Awaited<ReturnType<typeof ctx>>['c']) => (await c.db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_custom'`)).rows[0]!.id;
  const addBot = async (t: Awaited<ReturnType<typeof ctx>>) => { await mut(t.c, t.l, 'POST', base, { title: 'advisor', label: 'Sports Advisor', createRole: true }); return idOf(t.c); };
  const managed = (c: Awaited<ReturnType<typeof ctx>>['c'], user: string, roles: string[]) => c.db.query(
    `INSERT INTO account_links (guild_id, discord_user_id, player_id, status, method, managed_role_ids) VALUES ($1,$2,$3,'verified','self_claim',$4)`, [G1, user, `p-${user}`, roles]);

  it('removes ONLY the mapping by default: no Discord call at all, audited with the admin', async () => {
    const t = await ctx(); const id = await addBot(t); t.x.created.length = 0;
    const r = await mut(t.c, t.l, 'DELETE', `${base}/${id}`); expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ ok: true, positions: [], roleOutcome: { outcome: 'not_requested' } });
    expect(t.x.deleted).toEqual([]); expect(t.x.listCalls).toBe(0); expect(await rows(t.c)).toBe(0);
    expect((await audits(t.c)).map((a) => a.action)).toEqual(['custom_position.added', 'custom_position.removed']);
  });
  it('deleteRole=1 deletes a bot-created, unprivileged role whose only holders are managed by the bot', async () => {
    const t = await ctx(); const id = await addBot(t); await managed(t.c, D.ann, [R.made]); t.x.members = { status: 'ok', data: [D.ann] };
    const r = await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`); expect(r.json()).toMatchObject({ ok: true, roleOutcome: { outcome: 'role_deleted' } });
    expect(t.x.deleted).toEqual([`${G1}:${R.made}`]); expect((await audits(t.c)).map((a) => a.action)).toEqual(['custom_position.added', 'custom_position.removed', 'custom_position.role_deleted']);
  });
  it('an administrator-SELECTED role is NEVER deleted', async () => {
    const t = await ctx(); await mut(t.c, t.l, 'POST', base, body()); const id = await idOf(t.c);
    const r = await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`); expect(r.json()).toMatchObject({ roleOutcome: { outcome: 'role_kept', reason: 'not_created_by_bot' } });
    expect(t.x.deleted).toEqual([]); expect(await rows(t.c)).toBe(0);                           // the mapping itself is gone (explicit admin action)
    expect((await audits(t.c)).at(-1)).toMatchObject({ action: 'custom_position.role_kept', details: { reason: 'not_created_by_bot' } });
  });
  it.each([
    ['a member the bot does not manage holds the role', (t: any) => { t.x.members = { status: 'ok', data: [D.bob] }; }, 'unmanaged_members'],
    ['the member list cannot be read (error)', (t: any) => { t.x.members = { status: 'error', message: '403' }; }, 'members_unreadable'],
    ['the member list is incomplete', (t: any) => { t.x.members = { status: 'incomplete', missing: ['members:page_limit'] }; }, 'members_unreadable'],
    ['rate limited', (t: any) => { t.x.members = { status: 'rate_limited' }; }, 'members_unreadable'],
    ['the role carries a privileged permission (administrator)', (t: any) => { t.c.bot.roles.set(G1, t.c.bot.roles.get(G1).map((r: any) => (r.id === R.made ? { ...r, permissions: String(0x8) } : r))); }, 'role_privileged'],
    ['the role permissions are unreadable', (t: any) => { t.c.bot.roles.set(G1, t.c.bot.roles.get(G1).map((r: any) => (r.id === R.made ? { ...r, permissions: 'zzz' } : r))); }, 'role_permissions_unreadable'],
    ['the role list cannot be read', (t: any) => { t.c.bot.down = true; }, 'role_unreadable'],
  ])('KEPT when %s', async (_n, arrange, reason) => {
    const t = await ctx(); const id = await addBot(t); await managed(t.c, D.ann, [R.made]); t.x.members = { status: 'ok', data: [D.ann] }; arrange(t);
    const r = await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`); expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, roleOutcome: { outcome: 'role_kept', reason } }); expect(t.x.deleted).toEqual([]); expect(await rows(t.c)).toBe(0);
  });
  it('lists the strangers (capped) in the audit detail so an admin can see why the role stayed', async () => {
    const t = await ctx(); const id = await addBot(t); t.x.members = { status: 'ok', data: [D.bob] };
    await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`); expect((await audits(t.c)).at(-1)).toMatchObject({ action: 'custom_position.role_kept', details: { reason: 'unmanaged_members', detail: [D.bob] } });
  });
  it('the role no longer exists in Discord => kept with role_already_gone (nothing to delete)', async () => {
    const t = await ctx(); const id = await addBot(t); t.c.bot.roles.set(G1, t.c.bot.roles.get(G1)!.filter((r) => r.id !== R.made));
    expect((await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`)).json()).toMatchObject({ roleOutcome: { outcome: 'role_kept', reason: 'role_already_gone' } }); expect(t.x.deleted).toEqual([]);
  });
  it('a Discord failure while deleting is reported and audited; the mapping stays removed', async () => {
    const t = await ctx(); const id = await addBot(t); t.x.deleteResult = { ok: false, reason: 'bot_no_access', status: 403 };
    expect((await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`)).json()).toMatchObject({ roleOutcome: { outcome: 'role_delete_failed', reason: 'bot_no_access' } });
    expect((await audits(t.c)).at(-1)).toMatchObject({ action: 'custom_position.role_delete_failed', details: { reason: 'bot_no_access' } }); expect(await rows(t.c)).toBe(0);
  });
  it('without the bot write calls the role is kept (role_deletion_unavailable)', async () => {
    const t = await ctx(); const id = await addBot(t); delete (t.c.bot as any).deleteRole;
    expect((await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=1`)).json()).toMatchObject({ roleOutcome: { outcome: 'role_kept', reason: 'role_deletion_unavailable' } });
  });
  it('unknown id => 404, malformed id => 400, bad query => 422, viewer / other server => 403 (nothing deleted)', async () => {
    const t = await ctx(); const id = await addBot(t);
    expect((await mut(t.c, t.l, 'DELETE', `${base}/00000000-0000-0000-0000-000000000000`)).statusCode).toBe(404);
    expect((await mut(t.c, t.l, 'DELETE', `${base}/nope`)).statusCode).toBe(400);
    expect((await mut(t.c, t.l, 'DELETE', `${base}/${id}?deleteRole=yes`)).statusCode).toBe(422);
    expect((await mut(t.c, t.viewer, 'DELETE', `${base}/${id}`)).statusCode).toBe(403);
    expect((await mut(t.c, t.l, 'DELETE', `/api/guilds/${G2}/custom-positions/${id}`)).statusCode).toBe(403);
    expect(await rows(t.c)).toBe(1); expect(t.x.deleted).toEqual([]);
  });
  it('a standard (non-custom) mapping id is NOT found here', async () => {
    const t = await ctx(); await mut(t.c, t.l, 'POST', `/api/guilds/${G1}/mappings`, { kind: 'government_role', gameRef: 'minOfEconomy', discordRoleId: R.b });
    const id = (await t.c.db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_role'`)).rows[0]!.id;
    expect((await mut(t.c, t.l, 'DELETE', `${base}/${id}`)).statusCode).toBe(404);
    expect((await t.c.db.query(`SELECT 1 FROM role_mappings WHERE kind='government_role'`)).rows).toHaveLength(1);
  });
});

describe('Age of Nations does not get the WarEra-only custom positions', () => {
  it('GET reports allowed:false and POST is refused, and nothing is written', async () => {
    const { AON_OFFICE_CODES } = await import('@aon/core');
    try {
      setOfficeCodes(AON_OFFICE_CODES);
      const { c, l } = await ctx();
      expect(((await get(c, l, base)).json() as any).allowed).toBe(false);
      const r = await mut(c, l, 'POST', base, body()); expect(r.statusCode).toBeGreaterThanOrEqual(400); expect(r.statusCode).toBeLessThan(500);
      expect(await rows(c)).toBe(0);
    } finally { setOfficeCodes(WARERA_OFFICE_CODES); }
  });
});

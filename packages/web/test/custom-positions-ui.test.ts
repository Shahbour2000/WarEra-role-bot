import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import type { Fetched } from '@aon/core';
import { ADMIN, BASE, guildInfo, login, makeApp, role, type Ctx, type Login } from './harness.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
import { addCustomPosition, updateGuildSettings } from '@aon/db';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

const PUB = join(__dirname, '..', 'public'); const G1 = '100000001';
const R = { a: '400000000000000001', made: '400000000000000009' };
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
type Win = Window & typeof globalThis;
interface Page { win: Win; doc: Document; $: (s: string) => HTMLElement | null; $$: (s: string) => HTMLElement[]; calls: { method: string; url: string; status: number; body?: string }[] }
async function waitFor<T>(fn: () => T | null | undefined | false, label: string, ms = 8000): Promise<T> { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${label}`); await new Promise((r) => setTimeout(r, 20)); } }
async function open(c: Ctx, l: Login, lang: 'ar' | 'en'): Promise<Page> {
  const dom = new JSDOM(read('app.html'), { url: `${BASE}/app#/g/${G1}/roles`, runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window as unknown as Win; const calls: Page['calls'] = [];
  win.localStorage.setItem('aon_lang', lang); (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
  (win as unknown as { fetch: unknown }).fetch = async (url: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const method = opts.method ?? 'GET'; const headers: Record<string, string> = { ...(opts.headers ?? {}), cookie: `aon_session=${l.cookies['aon_session']}` }; if (method !== 'GET') headers['origin'] = BASE;
    const res = await c.app.inject({ method: method as 'GET', url: String(url), headers, ...(opts.body ? { payload: opts.body } : {}) });
    calls.push({ method, url: String(url), status: res.statusCode, ...(opts.body ? { body: opts.body } : {}) });
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
  };
  for (const f of ['i18n.js', 'common.js', 'picker.js', 'app.js']) win.eval(read(f));
  if (win.document.readyState !== 'loading') win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
  return { win, doc: win.document, calls, $: (s) => win.document.querySelector(s), $$: (s) => [...win.document.querySelectorAll<HTMLElement>(s)] };
}
const type = (p: Page, el: Element | null, v: string) => { if (!el) throw new Error('missing'); (el as HTMLInputElement).value = v; el.dispatchEvent(new p.win.Event('input', { bubbles: true })); };
const click = (p: Page, el: Element | null) => { if (!el) throw new Error('missing element'); el.dispatchEvent(new p.win.MouseEvent('click', { bubbles: true })); };
const select = (p: Page, el: Element | null, v: string) => { (el as HTMLSelectElement).value = v; el!.dispatchEvent(new p.win.Event('change', { bubbles: true })); };
const toast = (p: Page) => p.$('.toast')?.textContent ?? '';

async function boot(lang: 'ar' | 'en' = 'en', over: (c: Ctx, x: any) => void = () => undefined) {
  const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN)]);
  c.bot.roles.set(G1, [role(R.a, 3), role(G1, 0)]); c.bot.top.set(G1, 100);
  const x = { created: [] as string[], deleted: [] as string[], members: { status: 'ok', data: [] } as Fetched<string[]> };
  Object.assign(c.bot, {
    async createRole(g: string, a: { name: string }) { x.created.push(a.name); const r = role(R.made, 5, { name: a.name }); c.bot.roles.set(g, [...(c.bot.roles.get(g) ?? []), r]); return { ok: true, role: r }; },
    async deleteRole(g: string, id: string) { x.deleted.push(id); return { ok: true, alreadyGone: false }; },
    async listRoleMemberIds() { return x.members; },
  });
  over(c, x);
  const p = await open(c, l, lang); await waitFor(() => p.$('#cp-card') || p.$('#map-kind'), 'roles page');
  return { c, l, p, x };
}
const rows = async (c: Ctx) => (await c.db.query(`SELECT 1 FROM role_mappings WHERE kind='government_custom'`)).rows.length;
const confirmYes = async (p: Page) => { const b = await waitFor(() => p.$('.overlay .btn.danger'), 'confirm dialog'); click(p, b); await waitFor(() => !p.$('.overlay'), 'dialog closed'); };

describe('custom positions card (dashboard)', () => {
  it('shows the card with the warning, the empty state, the 7 titles and both role modes (English)', async () => {
    const { p } = await boot('en');
    expect(p.$('#cp-card h3')!.textContent).toBe('Custom government positions'); expect(p.$('#cp-warning')!.textContent).toMatch(/never deleted automatically/); expect(p.$('#cp-none')).toBeTruthy();
    expect([...(p.$('#cp-title') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['minOfDefense', 'minOfEconomy', 'minOfForeignAffairs', 'minOfInterior', 'minOfCommunication', 'chiefOfStaff', 'advisor']);
    expect([...(p.$('#cp-mode') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['existing', 'create']);
  });
  it('is fully Arabic (title, labels, positions) in the Arabic UI', async () => {
    const { p } = await boot('ar');
    expect(p.$('#cp-card h3')!.textContent).toBe('المناصب الحكومية المخصصة'); expect([...(p.$('#cp-title') as HTMLSelectElement).options].map((o) => o.textContent)).toContain('وزير الاتصالات');
    expect(p.$('#cp-card')!.textContent).not.toMatch(/cp_|cpt_/);       // no raw key leaks
  });
  it('offers the four offices without a dedicated kind by name and maps one', async () => {
    const { c, p } = await boot('en');
    select(p, p.$('#map-kind'), 'government_role');
    expect([...(p.$('#map-value') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['', 'minOfInterior', 'minOfCommunication', 'chiefOfStaff', 'advisor']);
    select(p, p.$('#map-value'), 'chiefOfStaff'); (p.$('#map-role') as unknown as { value: string }).value = R.a; click(p, p.$('#map-add'));
    await waitFor(() => p.calls.some((x) => x.method === 'POST' && x.url.endsWith('/mappings') && x.status === 200), 'saved');
    expect((await c.db.query(`SELECT game_ref FROM role_mappings WHERE kind='government_role'`)).rows).toEqual([{ game_ref: 'chiefOfStaff' }]);
    await waitFor(() => p.$$('tbody tr').some((r) => r.textContent!.includes('Chief of Staff')), 'saved row shown by name');
  });
  it.each([0, 4, 9, 20])('a renamed position (government of %i) says "Needs attention" and is moved to the new label', async (size) => {
    const members = Array.from({ length: size }, (_, i) => ({ playerId: `p${i}`, role: 'minOfDefense' as const, label: i === 0 ? 'Minister of Youth' : `Desk ${i}` }));
    const { c, p } = await boot('en', (cx) => { Object.assign(cx.game, { governmentRoster: async () => ({ status: 'ok', data: { countryId: 'eg', countryName: null, unknownRoles: [], members } }) }); });
    await updateGuildSettings(c.db, G1, { country_id: 'eg' }, null);
    const saved = await addCustomPosition(c.db, { guildId: G1, title: 'minOfDefense', label: 'Minister of Sports', discordRoleId: R.a, createdByBot: false, actor: null });
    if (!saved.ok) throw new Error(saved.code);
    p.win.location.hash = `#/g/${G1}/overview`; p.win.dispatchEvent(new p.win.Event('hashchange'));
    await waitFor(() => !p.$('#cp-card'), 'left the page');
    p.win.location.hash = `#/g/${G1}/roles`; p.win.dispatchEvent(new p.win.Event('hashchange'));
    await waitFor(() => p.$('#cp-card [data-position]'), 'saved row');
    if (!size) { expect(p.$('[data-attention]')).toBeNull(); return; }          // an empty government proves nothing
    expect(p.$('[data-attention]')!.textContent).toContain('Needs attention');
    select(p, p.$('[data-move]'), 'Minister of Youth'); click(p, p.$('[data-attention] button'));
    await waitFor(() => !p.$('[data-attention]') && p.$('#cp-card [data-position]')?.textContent?.includes('Minister of Youth'), 'moved');
    expect((await c.db.query(`SELECT display_label, discord_role_id FROM role_mappings WHERE kind='government_custom'`)).rows).toEqual([{ display_label: 'Minister of Youth', discord_role_id: R.a }]);
  });
  it('is not offered on a party server', async () => {
    const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN)]); await c.db.query(`UPDATE guilds SET community_type='party' WHERE guild_id=$1`, [G1]); c.bot.roles.set(G1, [role(R.a, 3)]); c.bot.top.set(G1, 100);
    const p = await open(c, l, 'en'); await waitFor(() => p.$('#map-kind'), 'roles page'); await new Promise((r) => setTimeout(r, 100)); expect(p.$('#cp-card')).toBeNull();
  });
  it('adds a position with an existing role (collapsed label) and shows it as a row', async () => {
    const { c, p } = await boot('en');
    select(p, p.$('#cp-title'), 'advisor'); type(p, p.$('#cp-label'), '  Sports   Advisor '); (p.$('#cp-card .rolepick') as unknown as { value: string }).value = R.a; click(p, p.$('#cp-add'));
    await waitFor(() => p.$('.proxy-row[data-position]'), 'new row');
    const post = p.calls.find((x) => x.method === 'POST' && x.url.endsWith('/custom-positions'))!; expect(JSON.parse(post.body!)).toEqual({ title: 'advisor', label: 'Sports Advisor', discordRoleId: R.a });
    expect(p.$('.proxy-row[data-position]')!.textContent).toMatch(/Sports Advisor/); expect(p.$('.proxy-row[data-position]')!.textContent).not.toMatch(/Created by the bot/); expect(await rows(c)).toBe(1);
  });
  it('create-role mode hides the picker, sends createRole (+ optional name) and marks the row as bot-created', async () => {
    const { c, p, x } = await boot('en');
    select(p, p.$('#cp-mode'), 'create'); expect((p.$('#cp-card .rolepick')!.closest('.field') as HTMLElement).hidden).toBe(true); expect((p.$('#cp-role-name')!.closest('.field') as HTMLElement).hidden).toBe(false);
    type(p, p.$('#cp-label'), 'Minister of Sports'); type(p, p.$('#cp-role-name'), 'Sports Minister'); click(p, p.$('#cp-add'));
    await waitFor(() => p.$('.proxy-row[data-position]'), 'new row');
    expect(JSON.parse(p.calls.find((q) => q.method === 'POST')!.body!)).toEqual({ title: 'minOfDefense', label: 'Minister of Sports', createRole: true, roleName: 'Sports Minister' });
    expect(x.created).toEqual(['Sports Minister']); expect(p.$('.proxy-row[data-position]')!.textContent).toMatch(/Created by the bot/); expect(await rows(c)).toBe(1);
  });
  it('an empty label or no role stops BEFORE any request, with a message', async () => {
    const { p } = await boot('en'); const before = p.calls.length;
    click(p, p.$('#cp-add')); expect(toast(p)).toBe('Enter the position name as the game shows it.');
    type(p, p.$('#cp-label'), 'X'); click(p, p.$('#cp-add')); expect(toast(p)).toBe('Choose a Discord role.');
    expect(p.calls.length).toBe(before);
  });
  it('a server refusal is shown as a readable message (duplicate)', async () => {
    const { p } = await boot('en');
    for (const n of [1, 2]) { await waitFor(() => p.$('#cp-label'), 'form'); type(p, p.$('#cp-label'), 'Same'); select(p, p.$('#cp-mode'), 'create'); click(p, p.$('#cp-add')); if (n === 1) await waitFor(() => p.$('.proxy-row[data-position]'), 'row'); }
    await waitFor(() => toast(p) === 'This position is already mapped.', 'duplicate toast');
  });
  it('removing an admin-selected role mapping asks ONCE and never requests role deletion', async () => {
    const { c, p } = await boot('en');
    type(p, p.$('#cp-label'), 'Keep'); (p.$('#cp-card .rolepick') as unknown as { value: string }).value = R.a; click(p, p.$('#cp-add')); await waitFor(() => p.$('.proxy-row[data-position] .btn.danger'), 'row');
    click(p, p.$('.proxy-row[data-position] .btn.danger')); await confirmYes(p);
    await waitFor(() => p.calls.some((q) => q.method === 'DELETE'), 'delete call'); const del = p.calls.find((q) => q.method === 'DELETE')!;
    expect(del.url).not.toContain('deleteRole'); await waitFor(() => p.$('#cp-none'), 'row gone'); expect(await rows(c)).toBe(0);
  });
  it('removing a bot-created position asks twice and requests role deletion; the outcome is reported', async () => {
    const { c, p, x } = await boot('en');
    select(p, p.$('#cp-mode'), 'create'); type(p, p.$('#cp-label'), 'Bot made'); click(p, p.$('#cp-add')); await waitFor(() => p.$('.proxy-row[data-position] .btn.danger'), 'row');
    click(p, p.$('.proxy-row[data-position] .btn.danger')); await confirmYes(p); await confirmYes(p);
    await waitFor(() => p.calls.some((q) => q.method === 'DELETE'), 'delete call'); expect(p.calls.find((q) => q.method === 'DELETE')!.url).toContain('?deleteRole=1');
    await waitFor(() => toast(p) === 'The mapping and the role were deleted.', 'outcome toast'); expect(x.deleted).toEqual([R.made]); expect(await rows(c)).toBe(0);
  });
  it('when the server keeps the role the admin is told why (members the bot does not manage)', async () => {
    const { p, x } = await boot('en');
    select(p, p.$('#cp-mode'), 'create'); type(p, p.$('#cp-label'), 'Bot made'); click(p, p.$('#cp-add')); await waitFor(() => p.$('.proxy-row[data-position] .btn.danger'), 'row');
    x.members = { status: 'ok', data: ['300000000000000077'] };
    click(p, p.$('.proxy-row[data-position] .btn.danger')); await confirmYes(p); await confirmYes(p);
    await waitFor(() => /does not manage/.test(toast(p)) || /members the bot/.test(toast(p)), 'kept toast'); expect(x.deleted).toEqual([]);
  });
  it('declining the first confirmation changes nothing', async () => {
    const { c, p } = await boot('en');
    type(p, p.$('#cp-label'), 'Keep'); (p.$('#cp-card .rolepick') as unknown as { value: string }).value = R.a; click(p, p.$('#cp-add')); await waitFor(() => p.$('.proxy-row[data-position] .btn.danger'), 'row');
    click(p, p.$('.proxy-row[data-position] .btn.danger')); const cancel = await waitFor(() => p.$('.overlay .btn:not(.danger)'), 'dialog'); click(p, cancel);
    await new Promise((r) => setTimeout(r, 80)); expect(p.calls.some((q) => q.method === 'DELETE')).toBe(false); expect(await rows(c)).toBe(1);
  });
});

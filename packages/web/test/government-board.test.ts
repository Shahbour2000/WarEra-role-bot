import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { WARERA_OFFICE_CODES, governmentBoard, setOfficeCodes, type Fetched, type GovernmentRoster } from '@aon/core';
import { updateGuildSettings } from '@aon/db';
import { ADMIN, BASE, SEND_ONLY, get, guildInfo, login, makeApp, role, type Ctx, type Login } from './harness.js';
setOfficeCodes(WARERA_OFFICE_CODES);

const G1 = '100000001', G2 = '100000002', ROLE = '400000000000000001';
const url = `/api/guilds/${G1}/government-board`;
const member = (playerId: string, r: string, label: string | null) => ({ playerId, role: r, label });
const roster = { members: [member('p1', 'minOfDefense', 'Minister of Sports'), member('p2', 'minOfDefense', ' minister  of sports '), member('p3', 'advisor', null)] } as unknown as GovernmentRoster;
async function ctx(read: Fetched<GovernmentRoster> = { status: 'ok', data: roster }) {
  const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN), guildInfo(G2, ADMIN)]);
  c.bot.roles.set(G1, [role(ROLE, 3), role(G1, 0)]); c.bot.top.set(G1, 100);
  await updateGuildSettings(c.db, G1, { community_type: 'country', country_id: 'eg' }, null);
  Object.assign(c.game, { governmentRoster: async () => read });
  return { c, l };
}

describe('government board: domain', () => {
  it('lists every fixed position when vacant, and nothing observed when the government is unread', () => {
    const b = governmentBoard([], 'eg', null);
    expect(b.fixed).toHaveLength(12);
    expect(b.fixed.every((r) => r.mapped.length === 0)).toBe(true);
    expect(b.observed).toBeNull();
  });
  it('groups a title by label, counts holders and marks the mapped role', () => {
    const b = governmentBoard([{ id: 'm', kind: 'government_custom', gameRef: 'minOfDefense|minister of sports', discordRoleId: ROLE }], 'eg', roster);
    expect(b.observed).toEqual([{ title: 'minOfDefense', label: 'Minister of Sports', holders: 2, discordRoleId: ROLE }]);
  });
});

describe('government board: API', () => {
  it('is read per server, refused to a viewer, and empty for a server without a government', async () => {
    const { c, l } = await ctx(); const viewer = await login(c, '77', [guildInfo(G1, SEND_ONLY)]);
    expect((await get(c, l, url)).json()).toMatchObject({ allowed: true, observed: [{ holders: 2 }] });
    expect((await get(c, viewer, url)).statusCode).toBe(403);
    await updateGuildSettings(c.db, G2, { community_type: 'party' }, null);
    expect((await get(c, l, `/api/guilds/${G2}/government-board`)).json()).toEqual({ allowed: false });
  });
  it('a failed read lists no custom titles', async () => {
    const { c, l } = await ctx({ status: 'error', message: 'down' });
    expect((await get(c, l, url)).json()).toMatchObject({ allowed: true, observed: null });
  });
});

const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
async function open(c: Ctx, l: Login, lang: 'ar' | 'en') {
  const dom = new JSDOM(read('app.html'), { url: `${BASE}/app#/g/${G1}/roles`, runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window as unknown as Window & typeof globalThis;
  win.localStorage.setItem('aon_lang', lang); (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
  (win as unknown as { fetch: unknown }).fetch = async (u: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const method = o.method ?? 'GET';
    const res = await c.app.inject({ method: method as 'GET', url: String(u), headers: { ...(o.headers ?? {}), cookie: `aon_session=${l.cookies['aon_session']}`, ...(method === 'GET' ? {} : { origin: BASE }) }, ...(o.body ? { payload: o.body } : {}) });
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
  };
  for (const f of ['i18n.js', 'common.js', 'picker.js', 'app.js']) win.eval(read(f));
  if (win.document.readyState !== 'loading') win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
  return win;
}
async function until<T>(fn: () => T | null | false): Promise<T> { for (let i = 0; i < 400; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timeout'); }

describe('government board: page', () => {
  it.each(['en', 'ar'] as const)('%s: a vacant fixed position and a shown title can each be given a role', async (lang) => {
    const { c, l } = await ctx(); const win = await open(c, l, lang);
    const pick = async (row: string) => {
      const el = await until(() => win.document.querySelector(`${row} .rolepick`) && win.document.querySelector(row));
      (el.querySelector('.rolepick') as unknown as { value: string }).value = ROLE;
      [...el.querySelectorAll('button')].at(-1)!.click();
    };
    const kinds = async () => (await c.db.query<{ kind: string }>(`SELECT kind FROM role_mappings WHERE guild_id=$1 ORDER BY kind`, [G1])).rows.map((r) => r.kind);
    await pick('[data-row="chiefOfStaff"]');
    await until(() => win.document.querySelector('[data-row="chiefOfStaff"] .btn.danger'));
    expect(await kinds()).toEqual(['government_role']);
    win.document.querySelector<HTMLButtonElement>('[data-row="chiefOfStaff"] .btn.danger')!.click();
    await until(() => !win.document.querySelector('[data-row="chiefOfStaff"] .btn.danger') && win.document.querySelector('[data-row="chiefOfStaff"]'));
    await pick('.gb-seen');
    await until(() => win.document.querySelector('.gb-seen') && !win.document.querySelector('.gb-seen .rolepick'));
    expect(await kinds()).toEqual(['government_custom']);
  });
  it('every shipped language has the board strings', () => {
    const w: { I18N?: Record<string, Record<string, string>> } = {};
    const files = readdirSync(PUB).filter((f) => /^i18n(-[\w-]+)?\.js$/.test(f));
    for (const f of ['i18n.js', ...files.filter((x) => x !== 'i18n.js').sort()]) new Function('window', read(f))(w);
    expect(Object.keys(w.I18N!)).toHaveLength(14);
    for (const [code, d] of Object.entries(w.I18N!)) {
      for (const k of ['gb_title', 'gb_intro', 'gb_seen', 'gb_holders', 'gb_none', 'gb_unavailable']) expect(d[k], `${code}: ${k}`).toBeTruthy();
      expect(d['gb_holders'], code).toContain('{n}');
    }
  });
});

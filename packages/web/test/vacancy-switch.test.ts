import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
import { ADMIN, BASE, SEND_ONLY, get, guildInfo, login, makeApp, mut, role, type Ctx, type Login } from './harness.js';
setOfficeCodes(WARERA_OFFICE_CODES);

const G1 = '100000001', G2 = '100000002';
const url = `/api/guilds/${G1}/settings`;
const stored = async (c: Ctx) => (await c.db.query<{ g: string; h: number | null }>(`SELECT guild_id AS g, vacancy_removal_hours AS h FROM guilds ORDER BY 1`)).rows;
async function ctx(type = 'country') {
  const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN), guildInfo(G2, ADMIN)]);
  c.bot.roles.set(G1, [role(G1, 0)]); c.bot.top.set(G1, 100);
  await c.db.query(`UPDATE guilds SET community_type=$2 WHERE guild_id=$1`, [G1, type]);
  return { c, l };
}

describe('vacant position removal switch: API', () => {
  it('stores 6 hours when on and nothing when off, for this server only', async () => {
    const { c, l } = await ctx(); const before = await stored(c);
    expect((await mut(c, l, 'PUT', url, { vacancyRemoval: true })).json()).toMatchObject({ settings: { vacancyRemoval: true } });
    expect(await stored(c)).toEqual(before.map((r) => (r.g === G1 ? { ...r, h: 6 } : r)));
    expect((await get(c, l, `/api/guilds/${G1}/custom-positions`)).json()).toMatchObject({ vacancyRemoval: true, vacancyRemovalHours: 6 });
    await mut(c, l, 'PUT', url, { vacancyRemoval: false });
    expect(await stored(c)).toEqual(before);
  });
  it('refuses a number, a viewer, and turning it on for a server without a government', async () => {
    const { c, l } = await ctx(); const viewer = await login(c, '77', [guildInfo(G1, SEND_ONLY)]);
    expect((await mut(c, l, 'PUT', url, { vacancyRemoval: 24 })).statusCode).toBe(422);
    expect((await mut(c, viewer, 'PUT', url, { vacancyRemoval: true })).statusCode).toBe(403);

    await c.db.query(`UPDATE guilds SET community_type='party' WHERE guild_id=$1`, [G1]);
    expect((await mut(c, l, 'PUT', url, { vacancyRemoval: true })).statusCode).toBe(422);
    expect((await mut(c, l, 'PUT', url, { vacancyRemoval: false })).statusCode).toBe(200);
    expect((await stored(c)).every((r) => r.h === null)).toBe(true);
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

describe('vacant position removal switch: page', () => {
  it.each(['en', 'ar'] as const)('%s: off by default; saving turns it on and replaces the "nothing is removed" notice', async (lang) => {
    const { c, l } = await ctx(); const win = await open(c, l, lang); const $ = (s: string) => win.document.querySelector<HTMLInputElement>(s);
    const box = await until(() => $('#cp-vacancy'));
    const dict = (win as unknown as { I18N: Record<string, Record<string, string>> }).I18N[lang]!;
    const note = dict['vr_note']!.replaceAll('{hours}', '6');
    expect(box.checked).toBe(false);
    expect($('#cp-warning')!.textContent).toBe(dict['cp_zero_warning']);

    expect($('#cp-vacancy-hint')!.textContent).toBe(note);
    box.checked = true; $('#cp-vacancy-save')!.click();
    await until(() => $('#cp-warning')?.textContent === note && $('#cp-vacancy')!.checked);
    expect($('#cp-vacancy-hint')).toBeNull();
    expect((await stored(c))[0]!.h).toBe(6);
  });
  it('every shipped language has the three strings with the {hours} placeholder', () => {
    const w: { I18N?: Record<string, Record<string, string>> } = {};
    const files = readdirSync(PUB).filter((f) => /^i18n(-[\w-]+)?\.js$/.test(f)).sort();   // i18n.js sorts after its locales
    for (const f of ['i18n.js', ...files.filter((x) => x !== 'i18n.js')]) new Function('window', read(f))(w);
    expect(Object.keys(w.I18N!)).toHaveLength(14);
    for (const [code, d] of Object.entries(w.I18N!)) {
      for (const k of ['vr_enable', 'vr_note', 'vr_saved']) expect(d[k], `${code}: ${k}`).toBeTruthy();
      expect(d['vr_enable'], code).toContain('{hours}'); expect(d['vr_note'], code).toContain('{hours}');
    }
  });
});

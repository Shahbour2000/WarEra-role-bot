import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { WARERA_OFFICE_CODES, countryChangeImpact, setOfficeCodes } from '@aon/core';
import { addCustomPosition, addRoleMapping, listRoleMappings, updateGuildSettings } from '@aon/db';
import { ADMIN, BASE, get, guildInfo, login, makeApp, mut, role, type Ctx, type Login } from './harness.js';
setOfficeCodes(WARERA_OFFICE_CODES);

const G1 = '100000001', G2 = '100000002', R1 = '400000000000000001', R2 = '400000000000000002';
const OLD = 'a'.repeat(24), NEW = 'b'.repeat(24);
const url = `/api/guilds/${G1}/settings`;
async function ctx() {
  const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN), guildInfo(G2, ADMIN)]);
  c.bot.roles.set(G1, [role(R1, 3), role(R2, 2), role(G1, 0)]); c.bot.top.set(G1, 100);
  await updateGuildSettings(c.db, G1, { community_type: 'country', country_id: OLD }, null);
  return { c, l };
}
const withMappings = async (c: Ctx) => {
  await addRoleMapping(c.db, { guildId: G1, kind: 'president', discordRoleId: R1, actor: '42' });
  await addCustomPosition(c.db, { guildId: G1, title: 'advisor', label: 'Sports', discordRoleId: R2, createdByBot: false, actor: '42' });
};
const country = async (c: Ctx) => (await c.db.query<{ id: string }>(`SELECT country_id AS id FROM guilds WHERE guild_id=$1`, [G1])).rows[0]!.id;

describe('country change: domain', () => {
  it('sorts mappings into follows, pauses and stops, and leaves fixed references alone', () => {
    const m = (kind: string, gameRef = '', countryId?: string) => ({ kind, gameRef, ...(countryId ? { countryId } : {}) });
    const out = countryChangeImpact([m('president'), m('citizen', 'other'), m('government_role', 'advisor'), m('government_custom', 'advisor|x', OLD), m('government_custom', 'advisor|y', NEW),
      m('country_party_president'), m('country_party_member', 'p'), m('country_unit_member', 'u'), m('party_member', 'p')], NEW);
    expect(out.map((x) => `${x.kind}:${x.effect}`)).toEqual(['president:follows', 'government_role:follows', 'government_custom:pauses', 'government_custom:follows', 'country_party_president:follows', 'country_party_member:stops', 'country_unit_member:stops']);
  });
});

describe('country change: API', () => {
  it('saves nothing until confirmed, then keeps every mapping', async () => {
    const { c, l } = await ctx(); await withMappings(c);
    const first = await mut(c, l, 'PUT', url, { countryId: NEW });
    expect(first.statusCode).toBe(409);
    expect(first.json()).toMatchObject({ error: 'country_change_unconfirmed' });
    expect(first.json().mappings.map((m: { effect: string }) => m.effect).sort()).toEqual(['follows', 'pauses']);
    expect(await country(c)).toBe(OLD);
    expect((await mut(c, l, 'PUT', url, { countryId: NEW, confirmCountryChange: true })).statusCode).toBe(200);
    expect(await country(c)).toBe(NEW);
    expect(await listRoleMappings(c.db, G1)).toHaveLength(2);
  });
  it('asks nothing when the country is unchanged, nothing is affected, or the country is taken', async () => {
    const { c, l } = await ctx();
    expect((await mut(c, l, 'PUT', url, { countryId: NEW })).statusCode).toBe(200);
    await withMappings(c);
    expect((await mut(c, l, 'PUT', url, { countryId: NEW })).statusCode).toBe(200);
    await updateGuildSettings(c.db, G2, { community_type: 'country', country_id: OLD }, null);
    expect((await mut(c, l, 'PUT', url, { countryId: OLD })).json()).toMatchObject({ error: 'country_reserved' });
    expect((await get(c, l, url)).json()).toMatchObject({ settings: { countryId: NEW } });
  });
});

const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
/** The page saves what its picker holds; the test swaps in the new country on the way out. */
async function open(c: Ctx, l: Login, lang: 'ar' | 'en') {
  const dom = new JSDOM(read('app.html'), { url: `${BASE}/app#/g/${G1}/setup`, runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window as unknown as Window & typeof globalThis;
  win.localStorage.setItem('aon_lang', lang); (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
  (win as unknown as { fetch: unknown }).fetch = async (u: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const method = o.method ?? 'GET';
    const body = o.body && String(u) === url ? JSON.stringify({ ...JSON.parse(o.body), countryId: NEW }) : o.body;
    const res = await c.app.inject({ method: method as 'GET', url: String(u), headers: { ...(o.headers ?? {}), cookie: `aon_session=${l.cookies['aon_session']}`, ...(method === 'GET' ? {} : { origin: BASE }) }, ...(body ? { payload: body } : {}) });
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
  };
  for (const f of ['i18n.js', 'common.js', 'picker.js', 'app.js']) win.eval(read(f));
  if (win.document.readyState !== 'loading') win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
  return win;
}
async function until<T>(fn: () => T | null | false): Promise<T> { for (let i = 0; i < 400; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timeout'); }

describe('country change: page', () => {
  it.each(['en', 'ar'] as const)('%s: lists what happens to each mapping and saves only after the box is ticked', async (lang) => {
    const { c, l } = await ctx(); await withMappings(c); const win = await open(c, l, lang);
    (await until(() => win.document.querySelector<HTMLButtonElement>('#save-settings'))).click();
    const dict = (win as unknown as { I18N: Record<string, Record<string, string>> }).I18N[lang]!;
    const list = await until(() => win.document.querySelector('.overlay .affected'));
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(list.textContent).toContain(dict['cc_follows']);
    expect(list.textContent).toContain(dict['cc_pauses']);
    const go = win.document.querySelector<HTMLButtonElement>('.overlay .btn.danger')!;
    expect(go.disabled).toBe(true);
    expect(await country(c)).toBe(OLD);
    win.document.querySelector<HTMLInputElement>('#removal-ack')!.click(); go.click();
    for (let i = 0; i < 400 && (await country(c)) !== NEW; i++) await new Promise((r) => setTimeout(r, 20));
    expect(await country(c)).toBe(NEW);
  });
  it('every shipped language has the dialog strings', () => {
    const w: { I18N?: Record<string, Record<string, string>> } = {};
    const files = readdirSync(PUB).filter((f) => /^i18n(-[\w-]+)?\.js$/.test(f));
    for (const f of ['i18n.js', ...files.filter((x) => x !== 'i18n.js').sort()]) new Function('window', read(f))(w);
    expect(Object.keys(w.I18N!)).toHaveLength(14);
    for (const [code, d] of Object.entries(w.I18N!)) {
      for (const k of ['cc_title', 'cc_intro', 'cc_follows', 'cc_pauses', 'cc_stops', 'cc_note', 'cc_ack', 'cc_btn']) expect(d[k], `${code}: ${k}`).toBeTruthy();
      expect(d['cc_intro'], code).toContain('{n}');
    }
  });
});

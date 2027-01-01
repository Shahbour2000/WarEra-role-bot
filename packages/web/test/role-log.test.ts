import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { ADMIN, BASE, SEND_ONLY, get, guildInfo, login, makeApp, mut, type Ctx, type Login } from './harness.js';

const G1 = '100000001', G2 = '100000002', CH = '500000000000000001';
const url = `/api/guilds/${G1}/role-log`;
async function ctx() {
  const c = await makeApp(); const l = await login(c, '42', [guildInfo(G1, ADMIN), guildInfo(G2, ADMIN)]);
  c.bot.listChannels = async (g: string) => (g === G1 ? [{ id: CH, name: 'logs', type: 0, position: 0 }] : []) as never;
  return { c, l };
}

describe('role log settings', () => {
  it('needs a channel of this server, is per server, and refuses a viewer', async () => {
    const { c, l } = await ctx(); const viewer = await login(c, '77', [guildInfo(G1, SEND_ONLY)]);
    expect((await mut(c, l, 'PUT', url, { enabled: true, channelId: null })).statusCode).toBe(422);
    expect((await mut(c, l, 'PUT', `/api/guilds/${G2}/role-log`, { enabled: true, channelId: CH })).statusCode).toBe(422);
    expect((await mut(c, viewer, 'PUT', url, { enabled: true, channelId: CH })).statusCode).toBe(403);
    expect((await mut(c, l, 'PUT', url, { enabled: true, channelId: CH })).json()).toEqual({ enabled: true, channelId: CH });
    expect((await get(c, l, `/api/guilds/${G2}/role-log`)).json()).toEqual({ enabled: false, channelId: null });
    // the embassy log has its own switch
    const emb = `/api/guilds/${G1}/embassy-log`;
    expect((await get(c, l, emb)).json()).toEqual({ enabled: false, channelId: null });
    expect((await mut(c, viewer, 'PUT', emb, { enabled: true, channelId: CH })).statusCode).toBe(403);
    await mut(c, l, 'PUT', emb, { enabled: true, channelId: CH }); await mut(c, l, 'PUT', url, { enabled: false, channelId: CH });
    expect((await get(c, l, emb)).json()).toEqual({ enabled: true, channelId: CH });
  });
});

const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
async function open(c: Ctx, l: Login, lang: 'ar' | 'en') {
  const dom = new JSDOM(read('app.html'), { url: `${BASE}/app#/g/${G1}/audit`, runScripts: 'outside-only', pretendToBeVisual: true });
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

describe('role log card', () => {
  it.each(['en', 'ar'] as const)('%s: switch and channel are saved from the audit page', async (lang) => {
    const { c, l } = await ctx(); const win = await open(c, l, lang);
    const box = await until(() => win.document.querySelector<HTMLInputElement>('#rlg-enabled'));
    box.checked = true; win.document.querySelector<HTMLSelectElement>('#rlg-channel')!.value = CH;
    win.document.querySelector<HTMLButtonElement>('#rlg-save')!.click();
    for (let i = 0; i < 400 && !(await get(c, l, url)).json().enabled; i++) await new Promise((r) => setTimeout(r, 20));
    expect((await get(c, l, url)).json()).toEqual({ enabled: true, channelId: CH });
    expect(win.document.querySelector('#elg-card h3')!.textContent).toBe((win as unknown as { I18N: Record<string, Record<string, string>> }).I18N[lang]!['elg_title']);
  });
});

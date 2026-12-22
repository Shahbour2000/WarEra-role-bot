import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { updateGuildSettings } from '@aon/db';
import { ADMIN, BASE, guildInfo, login, makeApp, type Ctx, type FakeGameWeb, type Login } from './harness.js';

const PUB = join(__dirname, '..', 'public'); const G1 = '100000001';
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
type Win = Window & typeof globalThis;
type Lang = 'ar' | 'en';
async function waitFor<T>(fn: () => T | null | undefined | false, label: string, ms = 8000): Promise<T> { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await new Promise((r) => setTimeout(r, 20)); } }

async function open(c: Ctx, l: Login, lang: Lang) {
  const dom = new JSDOM(read('app.html'), { url: `${BASE}/app#/g/${G1}/setup`, runScripts: 'outside-only', pretendToBeVisual: true }); const win = dom.window as unknown as Win;
  win.localStorage.setItem('aon_lang', lang); (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
  const statuses: Array<{ url: string; status: number; error?: string }> = [];
  (win as unknown as { fetch: unknown }).fetch = async (url: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const method = opts.method ?? 'GET'; const headers: Record<string, string> = { ...(opts.headers ?? {}), cookie: `aon_session=${l.cookies['aon_session']}` }; if (method !== 'GET') headers['origin'] = BASE;
    const res = await c.app.inject({ method: method as 'GET', url: String(url), headers, ...(opts.body ? { payload: opts.body } : {}) });
    statuses.push({ url: String(url), status: res.statusCode, error: res.statusCode >= 400 ? JSON.parse(res.body).error : undefined });
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
  };
  for (const f of ['i18n.js', 'common.js', 'picker.js', 'app.js']) win.eval(read(f));
  if (win.document.readyState !== 'loading') win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
  const doc = win.document;
  const pick = await waitFor(() => doc.querySelector<HTMLElement>('#type-area .picker[data-type="country"]'), 'country picker');
  const manual = pick.querySelector<HTMLElement>('.picker-manual')!;
  const input = pick.querySelector<HTMLInputElement>('.picker-input')!;
  const focus = () => input.dispatchEvent(new win.Event('focus'));
  const names = () => [...pick.querySelectorAll('li.picker-opt .picker-name')].map((o) => o.textContent);
  const status = () => pick.querySelector('.picker-status')!.textContent ?? '';
  return { pick, manual, focus, names, status, statuses };
}

async function world(countryId: string | null = null) {
  const c = await makeApp({ guilds: [G1] }); const l = await login(c, '42', [guildInfo(G1, ADMIN)]);
  await updateGuildSettings(c.db, G1, { community_type: 'country', country_id: countryId }, 'u');
  return { c, l, game: (c as unknown as { game: FakeGameWeb }).game };
}
const COUNTRIES = [{ id: '6813b6d546e731854c7ac85c', name: 'Bolivia' }, { id: '6813b6d546e731854c7ac835', name: 'Egypt' }];
const TEXT = {
  ar: { label: 'الدولة', error: 'تعذّر تحميل القائمة.', unknown: 'العنصر المحدَّد (الاسم غير متاح)' },
  en: { label: 'Country', error: 'Could not load the list.', unknown: 'Selected (name unavailable)' },
};

describe.each(['ar', 'en'] as const)('country picker on the setup page (%s)', (lang) => {
  it('lists the names from countryOptions() and offers no id field', async () => {
    const { c, l, game } = await world(); game.countriesRes = { status: 'ok', data: COUNTRIES };
    const p = await open(c, l, lang);
    expect(p.pick.querySelector('label')!.textContent).toBe(TEXT[lang].label);
    expect(p.manual.hidden).toBe(true);                                   // before the list is opened
    p.focus(); await waitFor(() => p.names().length === 2, 'options');
    expect(p.names()).toEqual(['Bolivia', 'Egypt']);
    expect(game.calls).toContain('countries');
    expect(p.manual.hidden).toBe(true);
    for (const x of COUNTRIES) expect(p.pick.querySelector('.picker-list')!.textContent).not.toContain(x.id);
  });

  it.each([
    ['the game offers no country list (503 game_unavailable)', (g: FakeGameWeb) => { (g as unknown as { countryOptions: undefined }).countryOptions = undefined; }, 503, 'game_unavailable'],
    ['the list read fails', (g: FakeGameWeb) => { g.countriesRes = { status: 'error', message: 'x' }; }, 503, 'game_error'],
  ] as const)('keeps the manual fallback when %s', async (_n, breakGame, code, error) => {
    const { c, l, game } = await world(); breakGame(game);
    const p = await open(c, l, lang); p.focus();
    await waitFor(() => p.status() === TEXT[lang].error, 'error message');
    expect(p.statuses.find((s) => s.url.includes('/entities/country?'))).toMatchObject({ status: code, error });
    expect(p.names()).toEqual([]);
    expect(p.manual.hidden).toBe(false);
  });

  it('a saved id that is not in the list gets no invented name', async () => {
    const { c, l, game } = await world('6813b6d546e731854c7ac999'); game.countriesRes = { status: 'ok', data: COUNTRIES };
    const p = await open(c, l, lang);
    await waitFor(() => p.statuses.some((s) => s.url.includes('/entities/country/')), 'name lookup');
    await new Promise((r) => setTimeout(r, 50));
    expect(p.pick.querySelector('.picker-selected .picker-name')!.textContent).toBe(TEXT[lang].unknown);
  });
});

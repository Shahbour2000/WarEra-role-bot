import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { claimLink } from '@aon/db';
import { ADMIN, BASE, guildInfo, login, makeApp, role } from './harness.js';

// docs/BRAND_IDENTITY.md section 9 (tabs, bottom bar, count badge) and the panel pattern layer of section 7.
const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const css = read('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
const token = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+);`).exec(css)?.[1]?.trim();
const G = '100000001';
const until = async <T>(fn: () => T | null | undefined | false) => {
  for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error('timeout');
};

describe('WarEra tabs and bottom bar: values', () => {
  it.each([
    ['--tab-h', '36px'], ['--botbar-h', '68px'], ['--nav-bg', '#0C1818'], ['--nav-on', '#ACC4C9'], ['--count-bg', '#A03A3C'],
    ['--count-ink', '#FFF'], ['--fs-tab', '10px'], ['--fs-count', '10px'],
  ])('%s is %s', (name, value) => { expect(token(name)).toBe(value); });
  // Owner rule 2026-12-26: 12px for Arabic, 10px only for numerals and Latin. The tab and bottom-bar labels are Arabic; the count badge is a numeral.
  it('raises the tab labels to 12px in Arabic and leaves the count badge at 10px', () => {
    const ar = css.match(/:root\[lang="ar"\] \{([^}]*)\}/)?.[1] ?? '';
    expect(ar).toMatch(/--fs-tab: 12px/);
    expect(ar).not.toMatch(/--fs-count/);
  });
  it('draws the active tab and the inactive tab', () => {
    expect(css).toMatch(/\.nav a, \.tabs a \{[^}]*min-block-size: var\(--tab-h\)[^}]*color: var\(--we-ink-2\)/);
    expect(css).toMatch(/\.nav a\[aria-current\], \.tabs a\[aria-current\] \{[^}]*background: var\(--we-surface-2\); color: var\(--we-ink-bright\); border-block-end-color: var\(--brand\)/);
    expect(css).toMatch(/\.tabs \{[^}]*background: var\(--nav-bg\); border-block-end: 1px solid var\(--we-bg-deep\)/);
  });
  it('shows the bottom bar only below the 1024px breakpoint, five equal items, 22px icons', () => {
    expect(css).toMatch(/\.botbar \{ display: none; \}/);
    expect(css).toMatch(/@media \(max-width: 1023px\) \{[\s\S]*?\.botbar:not\(\[hidden\]\) \{[^}]*grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.bb-icon \.icon \{ inline-size: 22px; block-size: 22px; \}/);
  });
  // At full width "Synchronization" broke after its 14th letter on a 390px phone.
  it('narrows the bottom bar labels within the width range of the guide', () => {
    expect(css).toMatch(/\.bb-label \{ font-stretch: 85%;/);
  });
  // Striping every card read as hazard tape on the live site: the 115 degree fill belongs to the battle bar only.
  it('keeps cards and dialogs flat', () => {
    expect(css).not.toMatch(/--fill-115|--stripe|repeating-linear-gradient/);
  });
  // The artwork is the game's own tile (owner, 2026-12-26): 368x368 at a 720 viewBox, tiled at 600px, colour fixed inside the file.
  it('tiles the panel pattern on cards and dialogs at the game size', () => {
    expect(css).toMatch(/\.wa-pattern::after, \.card::after, \.dialog::after \{[^}]*background-image: var\(--wa-pattern, none\); background-size: 600px auto; background-repeat: repeat; background-position: 50%;[^}]*mask-image: radial-gradient\(#000 0%, transparent 90%\)/);
    expect(css).toMatch(/--wa-pattern: url\(\/assets\/warera-pattern\.svg\)/);
    const svg = readFileSync(join(PUB, 'assets', 'warera-pattern.svg'), 'utf8');
    expect(svg).toMatch(/width='368' height='368' viewBox='0 0 720 720'/);
    expect(svg).toMatch(/stroke='#131C1E'/);
  });
});

describe('WarEra bottom bar in the dashboard', () => {
  async function open(hash: string, pending = 0) {
    const c = await makeApp();
    const l = await login(c, '42', [guildInfo(G, ADMIN)]);
    c.bot.roles.set(G, [role(G, 0), role('900001', 5)]); c.bot.top.set(G, 50);
    for (let i = 0; i < pending; i++) await claimLink(c.db, { guildId: G, discordUserId: `7000000${i}`, playerId: `p${i}`, username: `u${i}` });
    const dom = new JSDOM(read('app.html'), { url: `${BASE}/app${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window as unknown as Window & typeof globalThis;
    Object.assign(win, {
      matchMedia: () => ({ matches: false }),
      fetch: async (url: string) => {
        const r = await c.app.inject({ url, headers: { cookie: `aon_session=${l.cookies['aon_session']}` } });
        return { ok: r.statusCode < 400, status: r.statusCode, json: async () => JSON.parse(r.body) };
      },
    });
    for (const f of ['i18n.js', 'common.js', 'picker.js', 'app.js']) win.eval(read(f));
    if (win.document.readyState !== 'loading') win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
    return win.document;
  }
  const items = (d: Document) => [...d.querySelectorAll('#botbar a')];

  it('offers five existing pages with their existing labels and marks the current one', async () => {
    const d = await open(`#/g/${G}/verify`);
    await until(() => items(d).length === 5);
    expect(items(d).map((a) => a.getAttribute('href'))).toEqual(['overview', 'verify', 'roles', 'players', 'sync'].map((k) => `#/g/${G}/${k}`));
    expect(items(d).map((a) => a.querySelector('.bb-label')!.textContent)).toEqual(['نظرة عامة', expect.any(String), 'ربط الرتب', 'اللاعبون', expect.any(String)]);
    expect(items(d).filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href'))).toEqual([`#/g/${G}/verify`]);
    expect((d.getElementById('botbar') as HTMLElement).hidden).toBe(false);
  });
  it('stays hidden on the server list', async () => {
    const d = await open('#/');
    await until(() => d.querySelector('.card'));
    expect((d.getElementById('botbar') as HTMLElement).hidden).toBe(true);
  });
  it('counts the waiting links on the players item, and shows no badge for none', async () => {
    const d = await open(`#/g/${G}/overview`, 2);
    const n = await until(() => d.querySelector('#botbar .bb-count'));
    expect(n.closest('a')!.getAttribute('href')).toBe(`#/g/${G}/players`);
    expect(n.textContent).toBe('2');
    const none = await open(`#/g/${G}/overview`);
    await until(() => none.querySelector('#tab-content .card, .stats'));
    expect(none.querySelector('#botbar .bb-count')).toBeNull();
  });
});

describe('WarEra landing tab strip', () => {
  const html = read('landing.html');
  it('replaces the three header links with four tabs that use existing labels', () => {
    const d = new JSDOM(html).window.document;
    expect(d.querySelector('.l-nav')).toBeNull();
    expect([...d.querySelectorAll('.l-top .l-tabs a')].map((a) => [a.getAttribute('href'), a.getAttribute('data-i18n')]))
      .toEqual([['#feat-h', 'feat_h'], ['#how-h', 'how_t'], ['#safe-h', 'safe_h'], ['#faq-h', 'faq_h']]);
    for (const a of d.querySelectorAll('.l-tabs a')) expect(d.querySelector(a.getAttribute('href')!)).not.toBeNull();
  });
  it('follows the scroll position', async () => {
    const dom = new JSDOM(html, { url: `${BASE}/`, runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window as unknown as Window & typeof globalThis;
    Object.assign(win, { fetch: async () => ({ ok: false, json: async () => ({}) }) });
    const d = win.document;
    let scrolled = 0;
    const tops: Record<string, number> = { 'feat-h': 600, 'how-h': 1400, 'safe-h': 1800, 'faq-h': 2200 };
    for (const [id, top] of Object.entries(tops)) d.getElementById(id)!.getBoundingClientRect = () => ({ top: top - scrolled }) as DOMRect;
    d.querySelector('.l-top')!.getBoundingClientRect = () => ({ bottom: 100 }) as DOMRect;
    for (const f of ['i18n.js', 'common.js', 'landing.js']) win.eval(read(f));
    const current = () => [...d.querySelectorAll('.l-tabs a[aria-current="location"]')].map((a) => a.getAttribute('href'));
    const go = async (y: number) => { scrolled = y; win.dispatchEvent(new win.Event('scroll')); await new Promise((r) => setTimeout(r, 60)); };
    await go(0); expect(current()).toEqual([]);                 // still in the hero
    await go(500); expect(current()).toEqual(['#feat-h']);
    await go(1750); expect(current()).toEqual(['#safe-h']);
    await go(1300); expect(current()).toEqual(['#how-h']);     // and back up
  });
});

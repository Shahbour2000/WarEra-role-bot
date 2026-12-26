import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type Ctx } from './harness.js';

// docs/BRAND_IDENTITY.md section 5 names the families and weights; section 13 gives the two stacks.
const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const css = read('app.css');
const guide = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'BRAND_IDENTITY.md'), 'utf8');

const prop = (src: string, name: string) => new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(src)?.[1]?.replace(/["']/g, '').replace(/\s*,\s*/g, ',').trim();
const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => {
  const body = `${m[1]!};`;
  return {
    family: prop(body, 'font-family')!, weight: prop(body, 'font-weight')!, stretch: prop(body, 'font-stretch'),
    display: prop(body, 'font-display'), url: /url\("([^"]+)"\)/.exec(body)![1]!, range: prop(body, 'unicode-range')!,
  };
});
const of = (family: string) => faces.filter((f) => f.family === family);

describe('WarEra fonts', () => {
  it('declares exactly the three families the guide ships to the site', () => {
    expect([...new Set(faces.map((f) => f.family))].sort()).toEqual(['Cascadia Mono', 'IBM Plex Sans Arabic', 'Saira']);
  });
  it('uses the guide stacks, unchanged', () => {
    const g = prop(guide, '--we-font')!; const c = prop(css, '--we-font')!;
    // Our stack keeps the guide's families and appends a Cyrillic tail (Segoe UI, Noto Sans) for the Russian UI.
    expect(c.startsWith(g.replace(',system-ui,sans-serif', ''))).toBe(true);
    expect(c.endsWith(',system-ui,sans-serif')).toBe(true);
    expect(prop(css, '--we-mono')).toBe(prop(guide, '--we-mono'));
    expect([prop(css, '--font'), prop(css, '--mono')]).toEqual(['var(--we-font)', 'var(--we-mono)']);
  });
  it('keeps to the weights and widths the guide states', () => {
    expect([...new Set(of('IBM Plex Sans Arabic').map((f) => f.weight))].sort()).toEqual(['500', '600']);
    for (const f of of('Saira')) expect([f.weight, f.stretch]).toEqual(['100 900', '50% 125%']);
    for (const f of of('Cascadia Mono')) expect(f.weight).toBe('200 700');
    for (const f of faces) expect(f.display).toBe('swap');
  });
  it('loads Cascadia Mono for Arabic too, on the range the guide gives', () => {
    expect(css).toMatch(/cascadia-mono-arabic\.woff2"\)[^}]*unicode-range: U\+0600-06FF;/);
  });
  // A face whose unicode-range misses the letters is downloaded and then never used, so check coverage, not just presence.
  it('covers basic Latin and Western digits with Saira and Cascadia Mono, and Arabic with Plex and Cascadia Mono', () => {
    const covers = (family: string, ch: string) => of(family).some((f) => f.range.split(',').some((part) => {
      const [a, b] = part.trim().slice(2).split('-');
      const n = ch.codePointAt(0)!;
      return n >= parseInt(a!, 16) && n <= parseInt(b ?? a!, 16);
    }));
    for (const ch of 'AZaz09#@') for (const family of ['Saira', 'Cascadia Mono']) expect(covers(family, ch), `${family} ${ch}`).toBe(true);
    for (const ch of 'ابي') for (const family of ['IBM Plex Sans Arabic', 'Cascadia Mono']) expect(covers(family, ch), `${family} ${ch}`).toBe(true);
  });
  it('ships every declared file and no undeclared one, each with its licence', () => {
    const shipped = readdirSync(join(PUB, 'fonts'));
    expect(shipped.filter((f) => f.endsWith('.woff2')).sort()).toEqual(faces.map((f) => f.url.replace('/static/fonts/', '')).sort());
    for (const f of faces) expect(readFileSync(join(PUB, f.url.replace('/static/', ''))).subarray(0, 4).toString()).toBe('wOF2');
    expect(shipped.filter((f) => f.startsWith('LICENSE')).sort()).toEqual(['LICENSE-Cascadia-Mono-OFL.txt', 'LICENSE-IBM-Plex-OFL.txt', 'LICENSE-Saira-OFL.txt']);
  });
  it('makes no font request to another host', () => {
    for (const f of ['app.css', 'app.html', 'landing.html']) expect(read(f)).not.toMatch(/fonts\.(googleapis|gstatic)|url\(\s*["']?(https?:)?\/\/|@import/);
  });
  it('preloads only declared files, on both pages', () => {
    for (const page of ['app.html', 'landing.html']) {
      const hrefs = [...read(page).matchAll(/rel="preload" href="([^"]+)" as="font"/g)].map((m) => m[1]!);
      expect(hrefs, page).toEqual(['/static/fonts/plex-arabic-500.woff2', '/static/fonts/saira-latin.woff2']);
      for (const h of hrefs) expect(existsSync(join(PUB, h.replace('/static/', '')))).toBe(true);
    }
  });

  describe('served by the app', () => {
    let c: Ctx;
    beforeAll(async () => { c = await makeApp({ publicDir: PUB }); });
    afterAll(async () => { await c.app.close(); });
    it('answers every declared URL with a woff2', async () => {
      expect(faces.length).toBeGreaterThan(0);
      for (const f of faces) {
        const r = await c.app.inject(f.url);
        expect([f.url, r.statusCode, r.headers['content-type']]).toEqual([f.url, 200, 'font/woff2']);
      }
    });
  });
});

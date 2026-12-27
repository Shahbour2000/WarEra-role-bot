import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Owner decision 2026-12-26: where the game's stylesheet and docs/BRAND_IDENTITY.md disagree, the game wins.
// Owner decision 2026-12-27: the card is the one exception, it follows the guide (§10 fill, §13.5 ring).
// These values were read from the game by the owner; the corner marks, section colours and button roles are still to be decided.
const css = readFileSync(join(__dirname, '..', 'public', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! }));
const get = (sel: string, prop: string) => rules.filter((r) => r.sel === sel).flatMap((r) => [...r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))].map((m) => m[1]!.trim())).pop();
const token = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+);`).exec(css)?.[1]?.trim();
const hex = (name: string): string => { const v = token(name)!; const m = /^var\((--[\w-]+)\)$/.exec(v); return m ? hex(m[1]!) : v; };
const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const PANELS = ['.card', '.dialog', '.scroll', 'details', '.panel-side', '.menu', '.picker-list', '.toast', '.faq details'];
const HEADERS = '.card > h3:first-child, .stat > h3:first-child, .dialog > h3:first-child';

describe('panels', () => {
  it('have the game fill and edge', () => {
    expect(token('--panel-fill')).toBe('#172225');                                  // guide §10 card fill (owner, 2026-12-27)
    expect(token('--panel-shadow')).toBe('0 0 0 1px #090E0F, 0 1px 0 1px #090E0F');  // guide §13.5 ring, no soft shadow
  });
  it.each(PANELS)('%s is a panel', (sel) => {
    expect([get(sel, 'background'), get(sel, 'box-shadow')]).toEqual(['var(--panel-fill)', 'var(--panel-shadow)']);
  });
  it('keeps the pattern on top of the fill', () => {
    expect(css).toMatch(/\.wa-pattern::after, \.card::after, \.dialog::after \{[^}]*background-image: var\(--wa-pattern, none\); background-size: 600px auto/);
  });
  // The flat fill is lighter than the page, so panels still lift the secondary ink; every other text ink passes on it.
  it('keeps text readable on the fill', () => {
    expect(get(PANELS.join(', '), '--muted')).toBe('var(--text)');
    for (const ink of ['--text', '--text-bright', '--link', '--brand-text', '--ok', '--warn', '--danger', '--info']) {
      expect(contrast(hex(ink), '#172225'), `${ink} on the card fill`).toBeGreaterThanOrEqual(4.5);
    }
  });
  // Inputs stay dark inside panels, where a lifted placeholder would read as a typed value.
  it('leaves placeholders in the secondary ink', () => { expect(get('input::placeholder, textarea::placeholder', 'color')).toBe('var(--we-ink-2)'); });
});

describe('panel title bar', () => {
  // Neutral charcoal since the owner's 2026-12-26 decision: the group colour belongs to the card frame, and one accent per page.
  it('is one neutral charcoal bar on card, stat tile and dialog headers', () => {
    expect(token('--title-bar')).toBe('linear-gradient(90deg, #141B1D, #172225 60%, #141B1D)');
    expect(get(HEADERS, 'background')).toBe('var(--title-bar)');
    expect(get(HEADERS, 'color')).toBe('var(--text-bright)');
    for (const end of ['#141B1D', '#172225']) expect(contrast(hex('--text-bright'), end)).toBeGreaterThanOrEqual(4.5);
  });
});

// Seen in the browser: the older stat-tile heading rule came later and cancelled the bar's edge-to-edge margin and colour.
describe('stat tile title bar', () => {
  it('comes after the older stat heading rule, so it wins', () => {
    expect(css.indexOf(HEADERS)).toBeGreaterThan(css.indexOf('.stat > h3:first-child {'));
  });
});

describe('type and buttons', () => {
  it('uses a 14px base and keeps fields at 16px so iOS does not zoom', () => {
    expect(token('--fs-body')).toBe('14px');
    expect(token('--fs-input')).toBe('16px');
    expect(get('input, select, textarea', 'font-size')).toBe('var(--fs-input)');
  });
  it('sets headings in the game\'s Saira, the main one 36px on a 46.8px line', () => {
    expect(get('h1, h2, h3, h4', 'font-family')).toBe('var(--font)');
    expect(parseFloat(token('--fs-h1')!) * parseFloat(token('--lh-head')!)).toBeCloseTo(46.8);
  });
  it('gives buttons the game radius, padding and tracking, at 48px', () => {
    expect([get('.btn', 'border-radius'), get('.btn', 'padding'), get('.btn', 'min-block-size')]).toEqual(['var(--we-radius)', '1px var(--sp-4)', 'var(--btn-h)']);
    expect(token('--tr-button')).toBe('.06em');   // the game's .816px on a 13.6px button
    expect(css).toMatch(/:root\[lang="ar"\] \{[^}]*--tr-button: normal;[^}]*--tt-caps: none;/);
  });
});

describe('pattern and contact link', () => {
  // The pattern was twice pushed back above the text by later edits; this pins the stacking so it cannot happen quietly again.
  it('paints the panel pattern under the words', () => {
    expect(get('.wa-pattern, .card, .dialog', 'isolation')).toBe('isolate');
    expect(css).toMatch(/\.wa-pattern::after, \.card::after, \.dialog::after \{[^}]*z-index: -1/);
  });
  // A guest who taps the button must land on the profile, not on their own friends list.
  it('the developer contact link opens the profile', () => {
    const read = (f: string) => readFileSync(join(__dirname, '..', 'public', f), 'utf8');
    for (const page of ['landing.html', 'app.html']) {
      const html = read(page);
      expect(html).not.toContain('discord.com/channels/@me');
      expect(html).toContain('https://discord.com/users/1559424134855917651');
    }
  });
});

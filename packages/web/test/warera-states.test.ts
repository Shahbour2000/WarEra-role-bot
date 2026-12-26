import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md section 8. The expected colours are read from the guide's table, never retyped.
const css = readFileSync(join(__dirname, '..', 'public', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const guide = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'BRAND_IDENTITY.md'), 'utf8');
const table = /## 8\.([\s\S]*?)\n## /.exec(guide)![1]!.split('\n').filter((l) => /^\|.*#/.test(l)).map((l) => [...l.matchAll(/#[0-9A-Fa-f]{6}/g)].map((m) => m[0]));
const PREFIX = ['level', 'rare-blue', 'rare-violet', 'rare-red', 'gold', 'res', 'icon'];   // the table's row order
const value = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+);`).exec(css)?.[1]?.trim();
const hex = (name: string): string => { const v = value(name)!; const m = /^var\((--[\w-]+)\)$/.exec(v); return m ? hex(m[1]!) : v; };
const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const rule = (sel: string) => new RegExp(`(?:^|[}\\n])\\s*${sel.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

describe('WarEra functional colours', () => {
  it('reads seven roles from the guide', () => { expect(table).toHaveLength(7); });
  it.each(PREFIX.map((p, i) => [p, i] as const))('%s has the background, border and text of its row', (p, i) => {
    expect([value(`--${p}-bg`), value(`--${p}-line`), value(`--${p}-ink`)]).toEqual(table[i]!.slice(0, 3));
  });
  it('keeps the gold shine as its own token', () => { expect(value('--gold-shine')).toBe(table[4]![3]); });
  // The site shows states, not game items. The mapping is the approved plan's and lives in these lines only.
  it.each([['ok', 'res'], ['info', 'rare-blue'], ['warn', 'gold'], ['danger', 'rare-red']])('the %s state takes the %s colours', (state, role) => {
    expect([value(`--${state}-soft`), value(`--${state}-line`), value(`--${state}`)]).toEqual([`var(--${role}-bg)`, `var(--${role}-line)`, `var(--${role}-ink)`]);
  });
  it('keeps every state text readable on its own background', () => {
    for (const s of ['ok', 'info', 'warn', 'danger']) expect(contrast(hex(`--${s}`), hex(`--${s}-soft`)), s).toBeGreaterThanOrEqual(4.5);
  });
  it('draws badges and notices from the state tokens', () => {
    for (const [sel, s] of [['.badge.ok', 'ok'], ['.badge.warn', 'warn'], ['.badge.bad', 'danger'], ['.callout.info', 'info']] as const) {
      for (const d of [`var(--${s})`, `var(--${s}-line)`, `var(--${s}-soft)`]) expect(rule(sel), sel).toContain(d);
    }
    // one accent per page (owner, 2026-12-26): a warn callout speaks with the interface colours, not a third accent
    for (const d of ['var(--line-2)', 'var(--text)']) expect(rule('.callout.warn'), '.callout.warn').toContain(d);
  });
  it('draws the icon tiles with the icon colours', () => {
    for (const sel of ['.feature .ico', '.sc-ico']) for (const d of ['var(--icon-bg)', 'var(--icon-line)', 'var(--icon-ink)']) expect(rule(sel), sel).toContain(d);
  });
  it('leaves no status colour from before the guide', () => {
    expect(css).not.toMatch(/#(34d399|fbbf24|fb7185|60a5fa|22c55e|f59e0b|8b5cf6|3b82f6|ef4444|f6d98c|a6e3fa|fde68a)\b|rgb\((62 207 154|242 184 75|245 158 11|255 112 136|92 200 245|251 191 36)\b/i);
  });
  // Violet means level or rarity in the guide, so a tile with no state must not be violet.
  it('gives an untoned stat tile a neutral accent', () => {
    expect(rule('.card.stat')).toContain('--accent: var(--we-ink-2)');
    expect(css).not.toContain('--c-violet');
  });
  // Measured in the browser: the secondary ink was 4.18:1 in an info notice and 4.28:1 in an invalid row.
  it('lifts secondary text on the state backgrounds', () => {
    expect(rule('.notice, .callout, .card .signals li, tr.invalid td')).toContain('--muted: var(--text)');
    for (const s of ['ok', 'info', 'warn', 'danger']) expect(contrast(hex('--we-ink'), hex(`--${s}-soft`)), s).toBeGreaterThanOrEqual(4.5);
  });
});

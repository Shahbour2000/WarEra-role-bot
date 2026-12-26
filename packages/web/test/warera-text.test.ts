import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md section 2 names the text roles; the owner's rule: text meant to be read is never #4A6D74.
const css = readFileSync(join(__dirname, '..', 'public', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
const value = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+);`).exec(css)?.[1]?.trim();
/** Follows `var(--x)` until a literal. */
const hex = (name: string): string => { const v = value(name)!; const m = /^var\((--[\w-]+)\)$/.exec(v); return m ? hex(m[1]!) : v; };
const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const colourOf = (body: string) => /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(body)?.[1]?.trim();

describe('WarEra text colours', () => {
  it.each([['--text', '--we-ink'], ['--muted', '--we-ink-2'], ['--faint', '--we-ink-3'], ['--text-bright', '--we-ink-bright'], ['--link', '--we-link']])(
    '%s points at %s', (name, token) => { expect(value(name)).toBe(`var(${token})`); });
  it('gives links the link colour', () => {
    expect(colourOf(rules.find((r) => r.sel === 'a')!.body)).toBe('var(--link)');
  });
  it('uses the faint ink only on decorative marks', () => {
    const faint = rules.filter((r) => /var\(--faint\)|var\(--we-ink-3\)/.test(colourOf(r.body) ?? '')).map((r) => r.sel);
    expect(faint.sort()).toEqual(['.card li::marker', '.crumbs .icon', '.shortcut > .icon:last-child']);
  });
  it('writes no white text outside the imitation of Discord buttons', () => {
    expect(rules.filter((r) => /^#f{3}(f{3})?$/i.test(colourOf(r.body) ?? '')).map((r) => r.sel)).toEqual(['.dc-btn', '.btn.user-pill:hover, .btn.user-pill:focus-visible']);   // the account pill is a button surface
  });
  it('keeps every text role readable on the surfaces it sits on', () => {
    for (const bg of ['--bg', '--bg-2', '--panel', '--panel-2']) for (const fg of ['--text', '--muted', '--text-bright', '--link']) {
      expect(contrast(hex(fg), hex(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(hex('--text'), hex('--panel-3'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex('--we-red-pale'), hex('--brand-strong'))).toBeGreaterThanOrEqual(4.5);
  });
  // The secondary ink is only 4.08:1 on the raised panel colour, so floating layers painted with it lift their secondary text.
  it('lifts secondary text inside the layers painted with the raised panel colour', () => {
    expect(rules.find((r) => r.sel === '.menu, .picker-list, .toast, .val-chip')?.body).toContain('--muted: var(--text)');
  });
  // Found by scanning rendered pages: the light red initials were 4.18:1 on the avatar fill.
  it('draws avatar initials in the bright ink', () => {
    for (const sel of ['.srv-ava', '.avatar']) expect(colourOf(rules.find((r) => r.sel === sel)!.body), sel).toBe('var(--text-bright)');
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md section 5. The point of the tokens is that a rule can never invent a size or a weight of its own.
const css = readFileSync(join(__dirname, '..', 'public', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! })).filter((r) => r.sel !== '@font-face');
const decls = (prop: string) => rules.flatMap((r) => [...r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))].map((m) => `${r.sel} → ${m[1]!.trim()}`));
const outside = (prop: string, allowed: RegExp) => decls(prop).filter((d) => !allowed.test(d.split(' → ')[1]!));
const block = (sel: string) => rules.filter((r) => r.sel === sel).map((r) => r.body).join(';');
const token = (body: string, name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim();
const latin = block(':root');
const arabic = block(':root[lang="ar"]');

describe('WarEra type scale', () => {
  it.each([
    ['--fs-h1', '36px'], ['--fs-h2', '30px'], ['--fs-section', '18.4px'], ['--fs-body', '14px'], ['--fs-secondary', '14px'],
    ['--fs-button', '14px'], ['--fs-button-lg', '16px'], ['--fs-label', '10px'], ['--fs-mono', '11px'],
    ['--lh-head', '1.3'], ['--lh-section', '1.5'], ['--lh-body', '1.3'], ['--lh-secondary', '1.4'],
    ['--tr-label', '.12em'], ['--tr-button', '.96px'], ['--tr-mono', '.16em'], ['--weight-primary', '600'],
  ])('%s is %s', (name, value) => { expect(token(latin, name)).toBe(value); });

  it('takes every size, weight, line height, tracking and case from a token', () => {
    // html keeps 14.5px: it is the rem base of the spacing, not a text size (body sets the text size).
    expect(outside('font-size', /^var\(--fs-[\w-]+\)$/)).toEqual(['html → 14.5px']);
    expect(outside('font-weight', /^var\(--weight-(primary|secondary|mono)\)$/)).toEqual([]);
    expect(outside('line-height', /^(var\(--lh-[\w-]+\)|1)$/)).toEqual([]);
    expect(outside('letter-spacing', /^(var\(--tr-[\w-]+\)|normal)$/)).toEqual([]);
    expect(outside('text-transform', /^(var\(--tt-caps\)|none)$/)).toEqual([]);
    expect(outside('font', /^(inherit|var\(--weight-mono\) var\(--fs-mono\)\/var\(--lh-section\) var\(--mono\))$/)).toEqual([]);
  });
  it('gives Arabic at least 12px, and no tracking or capitals', () => {
    for (const name of ['--fs-label', '--fs-mono']) expect(parseFloat(token(arabic, name)!), name).toBeGreaterThanOrEqual(12);
    for (const name of ['--tr-label', '--tr-button', '--tr-mono']) expect(token(arabic, name), name).toBe('normal');
    expect(token(arabic, '--tt-caps')).toBe('none');
  });
  // A player or server name can be Arabic inside an English screen, so isolated names never get tracking or capitals.
  it('never tracks or capitalises an isolated name', () => {
    expect(block('bdi, :root [lang="ar"]')).toMatch(/letter-spacing: normal; text-transform: none/);
  });
  it('keeps browser-bold elements on the guide weight', () => {
    expect(block('strong, b, th')).toContain('font-weight: var(--weight-primary)');
  });
  // Found in the browser: the Arabic language toggle on an English screen was tracked like a Latin button.
  it('marks the language toggle with the language it is written in', () => {
    const js = readFileSync(join(__dirname, '..', 'public', 'common.js'), 'utf8');
    expect(js).toContain("lt.lang = lang === 'ar' ? 'en' : 'ar'");
  });

  it('Arabic headings take the Arabic stack, because the Latin mono cannot shape Arabic', () => {
    const arHeads = rules.filter((r) => /^:root\[lang="ar"\] h1/.test(r.sel));
    expect(arHeads.length).toBe(1);
    expect(arHeads[0]!.body).toContain('"IBM Plex Sans Arabic"');
    expect(arHeads[0]!.body).not.toContain('var(--mono)');
    // the Latin heading rule keeps the mono: the fix is scoped to Arabic, not a global font change
    expect(block('h1, h2, h3, h4')).toContain('font-family: var(--mono)');
  });
});

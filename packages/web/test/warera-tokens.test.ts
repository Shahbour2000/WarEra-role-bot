import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The 27 --we-* values are checked by warera-identity.test.ts. This file checks that the site actually USES them.
const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const css = read('app.css');
const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
const value = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+);`).exec(rules)?.[1]?.trim();

describe('WarEra tokens are the source of the site colours and fonts', () => {
  it.each([
    ['--bg', '--we-bg'], ['--bg-2', '--we-bg-deep'], ['--panel', '--we-surface'], ['--panel-2', '--we-surface-2'],
    ['--panel-3', '--we-panel-from'], ['--line', '--we-hairline'], ['--brand', '--we-red'], ['--brand-strong', '--we-red'],
    ['--brand-hover', '--we-red-deep'], ['--brand-text', '--we-red-ink'], ['--font', '--we-font'], ['--mono', '--we-mono'],
  ])('%s points at %s', (old, token) => {
    expect(value(old)).toBe(`var(${token})`);
  });
  // Status violet (--c-violet) belongs to the status-colour step and the #6d5dfb embed fallback to the panel-colour step.
  it('has no literal left from the old violet, blue-black or gold palette', () => {
    const left = rules.replace(/--c-violet:\s*#8b5cf6;/i, '').replace(/var\(--ep-color, #6d5dfb\)/i, '');
    const old = /#(07070b|0b0b11|0f0f16|15151f|1c1c29|262638|1e1e2b|2b2b3d|3c3c55|8b5cf6|6d28d9|7c3aed|c4b5fd|ede9fe|e9b949|1b1030|1b1d2b|34344d|55557a|cfd5ff|dcdff7)\b|rgb\((139 92 246|109 40 217|196 181 253|233 185 73|84 99 240|4 5 12|7 7 11|8 10 20|11 11 17)\b/gi;
    expect(left.match(old)).toBeNull();
  });
  it('gives both pages the guide background as theme colour', () => {
    for (const page of ['app.html', 'landing.html']) expect(read(page)).toContain('<meta name="theme-color" content="#0D1416">');
  });
  // The guide states no weight for these two roles, so each is decided once, here, and screens refer to the token.
  it('defines the secondary-text and mono weights once', () => {
    expect([value('--weight-secondary'), value('--weight-mono')]).toEqual(['600', '600']);   // the game sets body text at 600
    for (const name of ['--weight-secondary', '--weight-mono']) expect(rules.split(`${name}:`)).toHaveLength(2);
  });
});

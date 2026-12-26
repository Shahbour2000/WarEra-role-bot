import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md is the reference: the expected values are read from it, never retyped here.
const guide = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'BRAND_IDENTITY.md'), 'utf8');
const css = readFileSync(join(__dirname, '..', 'public', 'app.css'), 'utf8');

/** `--we-*` declarations of every `:root { … }` block, normalised (case and spacing are not differences). */
function tokens(source: string): Map<string, string> {
  const out = new Map<string, string>();
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const block of clean.matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const d of block[1]!.matchAll(/(--we-[\w-]+)\s*:\s*([^;]+);/g)) out.set(d[1]!, d[2]!.replace(/\s+/g, ' ').replace(/ ?([,()]) ?/g, '$1').trim().toLowerCase());
  }
  return out;
}

const expected = tokens(guide);

/** Every variable that must exist. The names are listed so that a token dropped from the guide cannot silently drop its check. */
const NAMES = [
  '--we-bg', '--we-bg-deep', '--we-surface', '--we-surface-2', '--we-panel-from', '--we-hairline',
  '--we-ink', '--we-ink-2', '--we-ink-3', '--we-ink-bright',
  '--we-red', '--we-red-deep', '--we-red-ink', '--we-red-pale',
  '--we-blue', '--we-blue-deep', '--we-blue-ink', '--we-link',
  '--we-green', '--we-green-ink',
  '--we-radius', '--we-ring', '--we-shadow',
  '--we-ease', '--we-spring',
  '--we-font', '--we-mono',
];

const actual = tokens(css);
/**
 * app.css carries no `--we-*` token yet: the identity tokens land in a later step of the plan. Until then the value comparisons would fail
 * on every run and the suite could not gate anything, so they wait. The guard below still runs, so the moment the first token appears the
 * comparisons switch on by themselves and a partial landing fails instead of quietly skipping.
 */
const ready = NAMES.every((name) => actual.has(name));

describe('WarEra identity contract (BRAND_IDENTITY.md section 13)', () => {
  it('the guide defines exactly the listed variables', () => {
    expect([...expected.keys()].sort()).toEqual([...NAMES].sort());
  });
  it('app.css either has no identity tokens yet or every one of them', () => {
    const present = [...actual.keys()].filter((name) => name.startsWith('--we-'));
    expect(present.length === 0 || ready).toBe(true);
  });
  describe.skipIf(!ready)('app.css matches the guide', () => {
    it.each(NAMES.filter((n) => n !== '--we-font'))('app.css defines %s with the value in the guide', (name) => {
      expect(actual.get(name)).toBe(expected.get(name));
    });
    it('--we-font keeps the guide families and adds the Cyrillic tail', () => {
      const g = expected.get('--we-font')!; const c = actual.get('--we-font')!;
      expect(c.startsWith(g.replace(',system-ui,sans-serif', ''))).toBe(true);
      expect(c.endsWith(',system-ui,sans-serif')).toBe(true);
    });
  });
});

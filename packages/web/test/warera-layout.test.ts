import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md section 11: grid, container, header, hero, section, breakpoint and motion.
const PUB = join(__dirname, '..', 'public');
const css = readFileSync(join(PUB, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! })).filter((r) => r.sel !== '@font-face');
const decls = rules.flatMap((r) => r.body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => ({ sel: r.sel, prop: d.slice(0, d.indexOf(':')).trim(), value: d.slice(d.indexOf(':') + 1).trim() })));
const get = (sel: string, prop: string) => decls.filter((d) => d.sel === sel && d.prop === prop).map((d) => d.value)[0];
const SIZE = /^((margin|padding)(-(block|inline|top|bottom|left|right)(-(start|end))?)?|(row-|column-)?gap|(min-|max-)?(width|height|inline-size|block-size))$/;

describe('4px grid', () => {
  it('defines the spacing steps on the grid', () => {
    const root = rules.filter((r) => r.sel === ':root').map((r) => r.body).join(';');
    expect([...root.matchAll(/--sp-\d: (\d+)px/g)].map((m) => Number(m[1]))).toEqual([4, 8, 12, 16, 24, 32, 48]);
  });
  it('keeps every margin, padding, gap, width and height on it', () => {
    // hairlines and the 1px visually-hidden box, plus the sizes the guide itself states
    const guide = ['.hero min-block-size 670', '.bc-flag inline-size 22', '.bc-bar block-size 6', '.bb-icon .icon inline-size 22', '.bb-icon .icon block-size 22', '.bb-count min-inline-size 18', '.bb-count block-size 18', '#boot i block-size 2'];
    // Deliberate exceptions: the boot progress hairline and the header's em-based sizes, which must follow their own text.
    const stated = [
      '.contact-btn .icon.fill inline-size 1.25em', '.contact-btn .icon.fill block-size 1.25em',
      '.btn.user-pill padding .2rem .75rem .2rem .25rem', '.btn.user-pill gap .5rem',
      '.btn.user-pill padding-inline-end .25rem', '.footer .contact-link gap .4rem',
    ];
    const off = decls.filter((d) => SIZE.test(d.prop)).flatMap((d) => {
      const key = `${d.sel} ${d.prop} ${d.value}`;
      if (stated.includes(key)) return [];
      if (/\d(rem|em)\b/.test(d.value)) return [key];
      return [...d.value.matchAll(/(\d*\.?\d+)px/g)].map((m) => Number(m[1])).filter((n) => n !== 1 && n % 4 !== 0 && !guide.includes(`${d.sel} ${d.prop} ${n}`)).map((n) => `${d.sel} ${d.prop} ${n}`);
    });
    expect(off).toEqual([]);
  });
});

describe('site measures', () => {
  it.each([
    ['.l-wrap', 'max-inline-size', '1280px'], ['.l-wrap', 'padding', 'var(--sp-2) var(--sp-3)'],
    ['.hero', 'min-block-size', '670px'],
  ])('%s %s is %s', (sel, prop, value) => { expect(get(sel, prop)).toBe(value); });
  it('makes a section about 500px', () => { expect(get('.section', 'min-block-size')).toBe('500px'); });
  it('makes both headers 64px', () => {
    expect(css).toContain('--topbar-h: 64px;');
    // landing: one row (brand, nav links, contact and account buttons) that stays 64px on a phone
    expect(get('.l-top', 'display')).toBe('flex');
    expect(get('.l-top', 'min-block-size')).toBe('var(--topbar-h)');
    // the edge belongs to the header's own border-block-end, drawn once
    expect(rules.find((r) => r.sel === '.l-top')!.body).toContain('border-block-end: 1px solid var(--we-bg-deep)');
    // three buttons share a phone for a signed-out visitor: without these the English login label took three lines (82px)
    expect(css).toMatch(/\.l-top \.btn \{ padding: 0 var\(--sp-2\); font-size: var\(--fs-button\); letter-spacing: normal; \}\s*\.l-top \{ column-gap: var\(--sp-1\); \}/);
    expect(get('.topbar', 'padding')).toMatch(/^var\(--sp-2\) /);
  });
});

describe('one breakpoint', () => {
  it('has 1023px and only the two narrow cases that are explained in the stylesheet', () => {
    const widths = [...css.matchAll(/@media \(((?:max|min)-width: \d+px)\)/g)].map((m) => m[1]);
    expect(widths).toContain('max-width: 1023px');
    expect(new Set(widths)).toEqual(new Set(['max-width: 1023px', 'max-width: 640px', 'max-width: 600px', 'max-width: 380px']));   // 600 is the popover's own cap
  });
});

/** Reasons a stylesheet could move something for a person who asked for no motion. */
function motionProblems(sheet: string): string[] {
  const out: string[] = [];
  const off = /@media \(prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{([^}]*)\}/.exec(sheet)?.[1] ?? '';
  if (!/animation: none !important/.test(off) || !/transition: none !important/.test(off)) out.push('the global reduced-motion rule does not cancel both');
  for (const m of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1]!.trim();
    for (const d of m[2]!.matchAll(/(?:^|;)\s*(transition|animation)(-[\w-]+)?\s*:\s*([^;]+)/g)) {
      if (d[3]!.trim().startsWith('none')) continue;
      if (/!important/.test(d[3]!)) out.push(`${sel}: !important beats the reduced-motion rule`);
      if (/::(?!before|after)/.test(sel)) out.push(`${sel}: the reduced-motion rule does not reach this pseudo-element`);
    }
  }
  return out;
}

describe('motion', () => {
  it('uses the guide curves and durations', () => {
    expect(css).toContain('--t-color: .15s ease; --t-hover: .32s var(--we-spring); --t-fade: .24s var(--we-ease);');
    for (const d of decls.filter((x) => x.prop === 'transition' && x.value !== 'none !important')) {
      for (const part of d.value.split(', ')) expect(part, d.sel).toMatch(/^[\w-]+ (var\(--t-(color|hover|fade)\)|0s( linear \.24s)?)$/);
    }
  });
  it('moves on hover with the spring', () => {
    for (const sel of ['.btn', '.shortcut']) expect(get(sel, 'transition'), sel).toContain('transform var(--t-hover)');
  });
  it('switches every transition and animation off for reduced motion', () => { expect(motionProblems(css)).toEqual([]); });
  it('would catch a transition or animation that escapes that rule', () => {
    expect(motionProblems(`${css} .x { transition: color 1s !important; }`)).toHaveLength(1);
    expect(motionProblems(`${css} .x::-webkit-slider-thumb { animation: spin 1s; }`)).toHaveLength(1);
    expect(motionProblems(css.replace('animation: none !important', ''))).toHaveLength(1);
  });
  it('gives the script entrances the same curve and range, and keeps them off for reduced motion', () => {
    const js = readFileSync(join(PUB, 'motion.js'), 'utf8');
    expect(js).toContain('bezier(0.4, 0, 0.2, 1)');
    const appear = js.split('\n').filter((l) => /opacity:/.test(l)).flatMap((l) => [...l.matchAll(/duration: (\d\.?\d*)/g)].map((m) => Number(m[1])));
    expect(appear.length).toBeGreaterThan(5);
    for (const n of appear) { expect(n).toBeGreaterThanOrEqual(0.2); expect(n).toBeLessThanOrEqual(0.4); }
    expect(js).toContain("matchMedia('(prefers-reduced-motion: reduce)').matches");
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md section 7. The contour and fog values are read from the guide's own code block.
const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const guide = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'BRAND_IDENTITY.md'), 'utf8');
const guideCss = /## 7\.[\s\S]*?```css\n([\s\S]*?)```/.exec(guide)![1]!;
const flat = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
const css = flat(read('app.css'));
/** Declarations of the first rule with exactly this selector. */
const decls = (source: string, selector: string) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[}{]) ?${esc} ?\\{([^{}]*)\\}`).exec(source);
  return m ? m[1]!.split(';').map((d) => d.trim()).filter(Boolean) : [];
};

describe('WarEra background: contour lines and fog', () => {
  const drift = (s: string) => /@keyframes fog-drift \{((?:[^{}]*\{[^{}]*\})+) ?\}/.exec(s)![1]!;
  it.each(['.map::before', '.map-fog', 'from', 'to'])('%s carries every declaration of the guide', (sel) => {
    const inKeyframes = sel === 'from' || sel === 'to';
    const source = inKeyframes ? drift(flat(guideCss)) : flat(guideCss);
    const actual = inKeyframes ? drift(css) : css;
    const want = decls(source, sel);
    expect(want.length).toBeGreaterThan(0);
    for (const d of want) expect(decls(actual, sel)).toContain(d);
  });
  it('switches the drift off for reduced motion, after the animation is declared', () => {
    const off = css.indexOf('@media (prefers-reduced-motion: reduce) { .map-fog { animation: none; } }');
    expect(off).toBeGreaterThan(css.indexOf('animation: fog-drift'));
  });
  it('sits behind the page, takes no clicks and uses the guide page gradient', () => {
    const map = decls(css, '.map');
    for (const d of ['position: fixed', 'inset: 0', 'z-index: -1', 'overflow: hidden', 'pointer-events: none', 'background: linear-gradient(45deg, #050607, #0D1416)']) expect(map).toContain(d);
  });
  // An opaque body background is painted above a negative layer and would hide the whole map.
  it('leaves the body unpainted so the layer shows', () => {
    expect(decls(css, 'body').filter((d) => d.startsWith('background'))).toEqual([]);
    expect(decls(css, 'html')).toContain('background: var(--bg)');
  });
  it.each(['app.html', 'landing.html'])('%s has the layer once, hidden from assistive technology', (page) => {
    expect(read(page).split('<div class="map" aria-hidden="true"><div class="map-fog"></div></div>')).toHaveLength(2);
  });
  it('drops the old dot grid', () => {
    expect(css).not.toMatch(/1px, transparent 1\.4px/);
  });
});

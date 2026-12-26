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
  it.each(['.map-fog', 'from', 'to'])('%s carries every declaration of the guide', (sel) => {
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
  // Owner decision 2026-12-26: the game is the reference here. The page is the game's own wavy tile over a flat #0D1416, and the
  // guide's concentric ring layer is gone (it read as the wrong shape on the live site).
  it('sits behind the page, takes no clicks and paints the game pattern', () => {
    const map = decls(css, '.map');
    for (const d of ['position: fixed', 'inset: 0', 'z-index: -1', 'overflow: hidden', 'pointer-events: none', 'background-color: #0D1416', 'background-image: var(--wa-pattern)', 'background-size: 600px auto', 'background-repeat: repeat']) expect(map).toContain(d);
    expect(css).not.toMatch(/repeating-radial-gradient|\\.map::before/);
  });
  // An opaque body background is painted above a negative layer and would hide the whole map.
  it('leaves the body unpainted so the layer shows', () => {
    expect(decls(css, 'body').filter((d) => d.startsWith('background'))).toEqual([]);
    expect(decls(css, 'html')).toContain('background: var(--bg)');
  });
  it.each(['app.html', 'landing.html'])('%s has the layer once, hidden from assistive technology', (page) => {
    const html = read(page);
    expect(html.split('<div class="map" aria-hidden="true">')).toHaveLength(2);
    expect(html).toContain('<div class="map" aria-hidden="true"><div class="map-fog"></div>');
  });
  it('drops the old dot grid', () => {
    expect(css).not.toMatch(/1px, transparent 1\.4px/);
  });
});

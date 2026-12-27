import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/BRAND_IDENTITY.md section 10 (cards and buttons).
const PUB = join(__dirname, '..', 'public');
const css = readFileSync(join(PUB, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const app = readFileSync(join(PUB, 'app.js'), 'utf8');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
const body = (sel: string) => rules.filter((r) => r.sel === sel).map((r) => r.body).join(';');
const get = (sel: string, prop: string) => [...body(sel).matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))].pop()?.[1]?.trim();
const token = (name: string) => new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;]+)`).exec(body(':root') )?.[1]?.trim();
const all = (prop: string) => rules.flatMap((r) => [...r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))].map((m) => [r.sel, m[1]!.trim()] as const));

describe('WarEra cards and buttons', () => {
  it.each([
    ['--btn-h', '48px'], ['--btn2-from', '#25373A'], ['--btn2-ink', '#ACC4C9'], ['--outline-fill', 'rgba(0,0,0,.25)'],
    ['--gold-line', '#775023'], ['--gold-ink', '#C99C6E'], ['--gold-bg', '#4D3317'], ['--badge-bg', '#0C1818'], ['--locked-opacity', '.45'],
    ['--shadow-hard-1', '1px 1px 0 #000'], ['--shadow-hard-2', '0 2px 10px #00000040'], ['--shadow-hard-3', '2px 2px 4px #00000040'],
    ['--r-flag', '2px'], ['--r-xs', '4px'], ['--r-sm', 'var(--we-radius)'], ['--r-md', 'var(--we-radius)'], ['--r-lg', 'var(--we-radius)'], ['--r-pill', '99px'],
    ['--fs-timer', '12px'], ['--fs-chip', '9px'], ['--glow-top', '45%'], ['--glow-hero', '60%'],
  ])('token %s is %s', (name, value) => { expect(token(name)).toBe(value); });

  it('draws the card from the guide values', () => {
    expect([get('.card', 'background'), get('.card', 'border'), get('.card', 'border-radius'), get('.card', 'box-shadow')])
      .toEqual(['var(--panel-fill)', '0', 'var(--we-radius)', 'var(--panel-shadow)']);   // the game's panel replaces the guide's flat card
    expect(get('.dialog', 'box-shadow')).toBe('var(--panel-shadow)');
  });

  // Owner, 2026-12-26: the game's four gradients replace the guide's five buttons; outlined, locked and supporter are gone because the game has none.
  it('draws the game\'s four button gradients with their own text colours', () => {
    expect([get('.btn', 'min-block-size'), get('.btn', 'border-radius')]).toEqual(['var(--btn-h)', 'var(--we-radius)']);
    expect([get('.btn', 'background'), get('.btn', 'color')]).toEqual(['linear-gradient(45deg, var(--btn2-from), var(--we-bg)) border-box', 'var(--btn2-ink)']);
    expect([get('.btn.primary', 'background'), get('.btn.primary', 'color')]).toEqual(['linear-gradient(45deg, var(--we-red), var(--we-red-deep)) border-box', 'var(--we-red-pale)']);
    expect([get('.btn.confirm', 'background'), get('.btn.confirm', 'color')]).toEqual(['linear-gradient(45deg, var(--we-green), var(--we-bg)) border-box', 'var(--we-green-ink)']);
    expect([get('.btn.danger', 'background'), get('.btn.danger', 'color')]).toEqual(['linear-gradient(45deg, #561E1F, var(--we-bg)) border-box', 'var(--we-red-ink)']);
    expect(get('.btn.ghost', 'background')).toBe('linear-gradient(45deg, var(--btn2-from), var(--we-bg)) border-box');
  });
  it('has no outlined, locked or supporter button any more', () => {
    expect(css).not.toContain('.btn.outlined');
    expect(css).not.toContain('.btn.locked');
    expect(css).not.toContain('.chip-supporter');
  });
  it('carries the game\'s eight-layer corner marks, each in its button\'s own colour', () => {
    expect(get('.btn::before', 'background-size')).toBe('5px 2px, 2px 5px, 5px 2px, 2px 5px, 5px 2px, 2px 5px, 5px 2px, 2px 5px');
    // Each face carries the bracket measured from the game itself, so no button can be white or another family's colour
    // (owner, 2026-12-26).
    expect(get('.btn::before', 'background-image')).toContain('linear-gradient(var(--mark), var(--mark))');
    expect([get('.btn', '--mark'), get('.btn.primary', '--mark'), get('.btn.confirm', '--mark'), get('.btn.danger', '--mark')]).toEqual(['#385258', '#C6494C', '#155B3E', '#802D30']);
    expect(css).not.toContain('currentColor, currentColor');
  });
  // The five landing sections in order green, blue, red, purple, green, and the final call to action red (owner, 2026-12-26).
  it('gives each landing section its colour, a 2px line above it and the corner wash', () => {
    expect(['.section.sec--green', '.section.sec--blue', '.section.sec--red', '.section.sec--purple'].map((s2) => get(s2, '--sec'))).toEqual(['#255A36', '#264892', '#802D30', '#58378B']);
    const landing = readFileSync(join(PUB, 'landing.html'), 'utf8');
    expect([...landing.matchAll(/<section class="section (sec--\w+)"/g)].map((m) => m[1])).toEqual(['sec--green', 'sec--blue', 'sec--red', 'sec--purple', 'sec--green']);
    expect(landing).toContain('<section class="final-cta sec--red">');
    // Owner, 2026-12-27: the section takes the guide's rule, one 2px line above it, not a frame around the whole section.
    const frame = rules.find((r) => r.sel.includes('.section[class*="sec--"]') && r.body.includes('border-block-start: 2px solid var(--sec)'));
    expect(frame?.body).toContain('linear-gradient(45deg, #050607, #0D1416)');
    expect(frame?.body).not.toContain('border: 2px solid var(--sec)');
    expect(get('.section[class*="sec--"], .final-cta[class*="sec--"]', 'border')).toBe('0');
  });
  it('gives each dashboard page its nav group colour', () => {
    expect(['general', 'roles', 'community', 'ops'].map((g) => get(`.content[data-group="${g}"]`, '--sec'))).toEqual(['#8A2F32', '#8A6A2B', '#2F5566', '#4B5058']);
    // Owner, 2026-12-27: the group colour is the guide's 2px line above the section, not a frame around every card.
    expect(get('.content[data-group] .page-head', 'border-block-start')).toBe('2px solid var(--sec)');
    expect(get('.content[data-group] .card', 'border')).toBeUndefined();
    expect(app).toContain("root.dataset.group = TAB_GROUP[r.tab] || 'general'");
  });
  // A size override would break the 48px rule silently.
  it('lets no button variant be shorter than the guide height', () => {
    expect(all('min-block-size').filter(([sel]) => /\.btn/.test(sel)).map(([, v]) => v).filter((v) => v !== 'var(--btn-h)')).toEqual([]);
  });
  it('uses the confirm button for approvals', () => {
    expect(app).toContain("`btn ${reject ? 'danger' : 'confirm'}`");
    expect(app.match(/btn primary[^\n]{0,80}t\('(approve|tpl_confirm)'\)/g)).toBeNull();
  });

  it('uses only the radii the guide lists (and circles)', () => {
    const ok = /^(var\(--(we-radius|r-(flag|xs|sm|md|lg|pill|bar))\)|50%|inherit|4px 0 0 4px|0 4px 4px 0|var\(--we-radius\) var\(--we-radius\) 0 0)$/;
    expect(all('border-radius').filter(([, v]) => !ok.test(v))).toEqual([]);
  });
  it('uses ring and hard shadows instead of soft ones', () => {
    const ok = /^(var\(--(we-ring|we-shadow|panel-shadow|ring|shadow-1|shadow-2)\)|none|inset -?3px 0 0 var\(--brand\))$/;
    // The rings around the logo images belong to the logo step, which is waiting for the artwork. The inset bar is the quiet
    // accent line of the active nav item (owner, 2026-12-26), a hard edge, not a soft shadow.
    expect(all('box-shadow').filter(([sel, v]) => !ok.test(v) && !/ img|hero-logo|\.rail-item|\.role-dot/.test(sel))).toEqual([]);
  });
  it('defines the battle card parts from the guide', () => {
    expect([get('.bc-flag', 'inline-size'), get('.bc-flag', 'block-size'), get('.bc-flag', 'border-radius'), get('.bc-flag', 'border')]).toEqual(['22px', '16px', 'var(--r-flag)', '1px solid var(--we-bg-deep)']);
    expect([get('.bc-timer', 'font-size'), get('.bc-timer', 'color')]).toEqual(['var(--fs-timer)', 'var(--we-ink)']);
    expect([get('.bc-bar', 'block-size'), get('.bc-bar', 'border-radius')]).toEqual(['6px', 'var(--r-bar)']);
    expect(get('.bc-bar > span', 'background')).toBe('linear-gradient(115deg, var(--bc-from), var(--bc-to))');
    expect([get('.bc-badge', 'inline-size'), get('.bc-badge', 'background'), get('.bc-badge', 'border-color')]).toEqual(['20px', 'var(--badge-bg)', 'var(--bc-accent)']);
  });
  it('keeps the glow strengths out of the rules', () => {
    expect(css).not.toMatch(/var\(--we-panel-from\) (45|60)%/);
    expect(css).toContain('var(--we-panel-from) var(--glow-top)');
    expect(css).toContain('var(--we-panel-from) var(--glow-hero)');
  });
  // .grid > .card is display:block on the landing page, so the flex gap never applied and the title touched its text.
  it('spaces a feature card title from its text', () => {
    expect(get('.feature h3', 'margin')).toBe('var(--sp-2) 0');
  });
  // Surfaces that act as cards under other class names: tables, folding sections, side panel, and the floating layers.
  it.each(['.scroll', 'details', '.panel-side'])('%s takes the card values', (sel) => {
    expect([get(sel, 'background'), get(sel, 'border'), get(sel, 'border-radius'), get(sel, 'box-shadow')])
      .toEqual(['var(--panel-fill)', '0', 'var(--we-radius)', 'var(--panel-shadow)']);
  });
  it.each(['.menu', '.picker-list', '.toast'])('%s floats, so it takes the raised card values', (sel) => {
    expect([get(sel, 'background'), get(sel, 'border'), get(sel, 'border-radius'), get(sel, 'box-shadow')])
      .toEqual(['var(--panel-fill)', '0', 'var(--we-radius)', 'var(--panel-shadow)']);
  });
  it('keeps the failed toast told apart by its border', () => {
    expect(get('.toast.bad', 'border')).toBe('1px solid var(--danger-line)');
  });
  // Forced-colours mode drops shadows, so every surface drawn with a ring needs a real border there.
  it('gives ringed surfaces a border in forced-colours mode', () => {
    const forced = /@media \(forced-colors: active\) \{([\s\S]*?\})\s*\}/.exec(css)![1]!;
    for (const sel of ['.card', '.scroll', 'details', '.panel-side', '.menu', '.picker-list', '.toast', '.dialog']) expect(forced, sel).toContain(sel);
  });
});

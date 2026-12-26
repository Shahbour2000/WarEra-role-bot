/**
 * The first-visit boot screen has to stay free: no extra request, no new copy, no artificial delay, and it must never be able
 * to stick on screen. These tests read the shipped files, because the point is what the browser is actually served.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as { version: string };

describe('boot screen', () => {
  for (const page of ['landing.html', 'app.html']) {
    it(`${page}: present, hidden until the script says it is the first visit in this tab`, () => {
      const html = read(page);
      expect(html).toContain('<div id="boot" hidden');
      expect(html).toContain("sessionStorage.getItem('warera-boot')");
      expect(html).toContain("sessionStorage.setItem('warera-boot','1')");
      expect(html).toContain('b.hidden=false');
    });
    it(`${page}: reuses the header mark, so it costs no new request`, () => {
      const html = read(page);
      const boot = html.slice(html.indexOf('<div id="boot"'), html.indexOf('</div>', html.indexOf('<div id="boot"')));
      expect(boot).toContain('/static/brand/mark-64.png');
      expect(html).toContain('/static/brand/mark-64.png');            // the same file the header already loads
    });
    it(`${page}: removed on DOMContentLoaded or load, with a short fallback so it can never stick`, () => {
      const html = read(page);
      expect(html).toContain("document.addEventListener('DOMContentLoaded',off");
      expect(html).toContain("window.addEventListener('load',off");
      expect(html).toContain('setTimeout(off,1500)');
    });
    it(`${page}: the version shown is the package version`, () => {
      const html = read(page);
      expect(html).toContain(`<p class="b-ver">v${pkg.version}</p>`);
    });
  }
  it('the stylesheet cancels the animation for prefers-reduced-motion and keeps the boot rules', () => {
    const css = read('app.css');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ #boot \.b-bar i \{ animation: none/);
    expect(css).toContain('#boot[hidden] { display: none; }');
  });
  it('no <style> block was added to the pages: the rules live in the stylesheet', () => {
    for (const page of ['landing.html', 'app.html']) expect(read(page)).not.toContain('#boot{');
  });
});

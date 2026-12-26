/**
 * The first-visit boot screen has to stay free and it must never be able to stick: no extra request, no new copy,
 * no artificial minimum display time. These tests read the files the browser is actually served.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as { version: string };

describe('boot screen', () => {
  for (const page of ['landing.html', 'app.html']) {
    it(`${page}: shows on the first visit in a tab and is skipped afterwards, before the body paints`, () => {
      const html = read(page);
      expect(html).toContain("sessionStorage.getItem('bootSeen')");
      expect(html).toContain("className += ' boot-skip'");
      expect(html).toContain("sessionStorage.setItem('bootSeen', '1')");
      expect(html.indexOf("sessionStorage.getItem('bootSeen')")).toBeLessThan(html.indexOf('<body>'));
    });
    it(`${page}: reuses the header mark, so it costs no new request`, () => {
      const html = read(page);
      const boot = html.slice(html.indexOf('<div id="boot"'), html.indexOf('</div>', html.indexOf('<div id="boot"')));
      expect(boot).toContain('/static/brand/mark-64.png');
    });
    it(`${page}: hidden as soon as the page is ready, with a short fallback, and no artificial minimum`, () => {
      const html = read(page);
      if (page === 'landing.html') {
        expect(html).toContain("addEventListener('DOMContentLoaded', hide)");
        expect(html).toContain('setTimeout(hide, 800)');
      } else {
        expect(html).toContain('window.__bootDone');                  // the dashboard hides it when the app says it is ready
        expect(html).toMatch(/setTimeout\(window\.__bootDone, 1500\)/);
      }
      expect(html).not.toMatch(/300 - \(Date\.now/);                 // a minimum display time is exactly what the owner ruled out
    });
    it(`${page}: carries the version, the loading line in both languages and the sample box`, () => {
      const html = read(page);
      expect(html).toContain(`<div class="b-ver">v${pkg.version}</div>`);
      expect(html).toContain('جارٍ التحميل…');
      expect(html).toContain('Loading…');
      expect(html).toContain('<div class="b-skel">');
    });
    it(`${page}: the loading line is the dictionary's own sentence, not new copy`, () => {
      const dict = read('i18n.js');
      expect(dict).toContain("loading: 'جارٍ التحميل…'");
      expect(dict).toContain("loading: 'Loading…'");
    });
  }
  it('reduced motion turns the sweep off', () => {
    for (const page of ['landing.html', 'app.html']) {
      expect(read(page)).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ #boot i::after \{ animation: none/);
    }
  });
});

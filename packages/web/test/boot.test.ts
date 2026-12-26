/**
 * The first-visit boot screen has to stay free and it must never be able to stick: no extra request, no new copy,
 * no artificial minimum display time. These tests read the files the browser is actually served.
 *
 * The screen is a file, not an inline block: production sends `script-src 'self'` and `style-src 'self'`, so an inline
 * <script> or <style> is dropped by the browser and the screen would render as loose text. The rules live in app.css
 * (render-blocking in the head, so they are applied before the body paints) and the behaviour in /static/boot.js.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as { version: string };

describe('boot screen', () => {
  for (const page of ['landing.html', 'app.html']) {
    it(`${page}: loads the boot script from the head, before the body, with its cap and its end mode`, () => {
      const html = read(page);
      expect(html).toContain('<script src="/static/boot.js"');
      expect(html.indexOf('/static/boot.js')).toBeLessThan(html.search(/<body[\s>]/));
      expect(html).toMatch(/data-fallback="(800|1500)"/);
      expect(html).toMatch(/data-hide="(dom|signal)"/);
      expect(html).not.toContain('<style');
      expect(html).not.toMatch(/<script(?![^>]*\ssrc=)/);
    });
    it(`${page}: reuses the header mark, so it costs no new request`, () => {
      const html = read(page);
      const boot = html.slice(html.indexOf('<div id="boot"'), html.indexOf('</div>', html.indexOf('<div id="boot"')));
      expect(boot).toContain('/static/brand/mark-64.png');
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

  it('boot.js shows once per tab session, before the body paints, and can never stick', () => {
    const js = read('boot.js');
    expect(js).toContain("sessionStorage.getItem('bootSeen')");
    expect(js).toContain("className += ' boot-skip'");
    expect(js).toContain("sessionStorage.setItem('bootSeen', '1')");
    expect(js).toContain('window.__bootDone');                     // the dashboard hides it when the app says it is ready
    expect(js).toMatch(/setTimeout\(hide, fallback\)/);             // the cap the tag carries
    expect(js).toMatch(/mode === 'dom'\) hide\(\)/);                // the landing hides it on DOMContentLoaded
    expect(js).not.toMatch(/300 - \(Date\.now/);                    // a minimum display time is exactly what the owner ruled out
  });

  it('the screen is styled from app.css, where style-src self allows it', () => {
    const css = read('app.css');
    expect(css).toContain('#boot { position: fixed;');
    expect(css).toContain('html.boot-skip #boot { display: none; }');
    expect(css).toContain('#boot .b-skel s {');
    expect(css).toContain('#boot .b-ver {');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ #boot i::after \{ animation: none/);
  });
});

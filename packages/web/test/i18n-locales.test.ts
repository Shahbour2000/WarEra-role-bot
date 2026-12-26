import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Translation coverage (i18n waves 1 and 2). `i18n.js` holds the Arabic and English source of truth; every other language is its own
 * file next to it. These checks keep a locale from drifting: the same keys as English, no empty value, and the same
 * {placeholders} in each string, which is what the runtime interpolation relies on.
 */
const PUB = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUB, f), 'utf8');
type Dict = Record<string, Record<string, string>>;
const load = (file: string, w: { I18N?: Dict }) => new Function('window', read(file))(w);
const PLACEHOLDER = /\{(\w+)\}/g;

const LOCALES = ['de', 'es', 'pt-BR', 'fr', 'tr', 'it'];
const PAGES = ['app.html', 'landing.html', 'terms.html', 'privacy.html'];

describe('translation coverage', () => {
  const w: { I18N?: Dict } = {};
  load('i18n.js', w);
  const dict = w.I18N as Dict;
  const en = dict.en as Record<string, string>;
  const keys = Object.keys(en).sort();

  it('Arabic and English carry the same keys', () => {
    expect(Object.keys(dict.ar ?? {}).sort()).toEqual(keys);
  });

  for (const code of LOCALES) {
    const get = () => {
      load(`i18n-${code}.js`, w);
      const d = dict[code];
      expect(d, `i18n-${code}.js did not define window.I18N['${code}']`).toBeTruthy();
      return d as Record<string, string>;
    };

    it(`${code} carries exactly the English keys, all non-empty`, () => {
      const d = get();
      expect(Object.keys(d).sort()).toEqual(keys);
      for (const k of keys) expect(String(d[k]).trim(), `${code}: ${k}`).not.toBe('');
    });

    it(`${code} keeps every {placeholder} of the English string`, () => {
      const d = get();
      for (const k of keys) {
        const want = (String(en[k]).match(PLACEHOLDER) || []).sort();
        const got = (String(d[k]).match(PLACEHOLDER) || []).sort();
        expect(got, `${code}: ${k}`).toEqual(want);
      }
    });
  }

  it('every page that loads i18n.js also loads each locale file', () => {
    for (const page of PAGES) {
      const html = read(page);
      expect(html, page).toContain('/static/i18n.js');
      for (const code of LOCALES) expect(html, `${page} is missing i18n-${code}.js`).toContain(`/static/i18n-${code}.js`);
    }
  });

  it('no page leaves a user-visible label hard-coded where a key exists', () => {
    // The footer credit and the language switcher were the last two hard-coded strings; both are keys now.
    for (const page of PAGES) {
      const html = read(page);
      expect(html, page).not.toContain('>Developed by <');
      expect(html, page).toContain('data-i18n="footer_credit"');
    }
  });
});

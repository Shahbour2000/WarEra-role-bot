import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Owner, 2026-12-26: the footer is three things only, so a support link can be added later without untangling anything.
const pub = join(__dirname, '..', 'public');
describe('the site footer', () => {
  for (const page of ['landing.html', 'app.html']) {
    it(`${page}: credit, privacy, terms, and nothing else`, () => {
      const footer = /<footer class="footer">([\s\S]*?)<\/footer>/.exec(readFileSync(join(pub, page), 'utf8'))?.[1] ?? '';
      expect(footer).toContain('Developed by');
      expect(footer).toContain('https://app.warera.io/user/6b0d92bebf061076fddeb014');
      expect(footer).toContain('href="/privacy"');
      expect(footer).toContain('href="/terms"');
      expect(footer).toContain('<nav class="footer-links"');
      expect(footer).not.toContain('js-contact');
      expect(footer).not.toContain('footer_note');
    });
  }
});

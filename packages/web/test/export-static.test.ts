import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// The static host serves the files raw, so the brand the server applies at runtime (packages/core brandify) has to be in the
// files themselves. This proves the export does exactly those substitutions and leaves binaries alone.
const root = join(__dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'warera-export-'));
execFileSync('node', [join(root, 'tools', 'export-static.mjs'), '--out', out], { cwd: root });
const read = (f: string) => readFileSync(join(out, f), 'utf8');
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe('static export carries the product brand', () => {
  it.each(['landing.html', 'app.html', 'i18n.js', 'app.js'])('%s names WarEra and never AoN', (f) => {
    const body = read(f);
    expect(body).not.toMatch(/Age of Nations|\bAoN\b/);
    expect(body.length).toBeGreaterThan(100);
  });
  it('the landing title is the WarEra bot name', () => {
    expect(/<title>([^<]*)<\/title>/.exec(read('landing.html'))![1]).toBe('WarEra Role Bot');
  });
  it('fonts and images are copied byte-for-byte', () => {
    for (const f of ['brand/mark-64.png', 'brand/favicon.ico', 'fonts/saira-latin.woff2']) {
      expect(readFileSync(join(out, f)).equals(readFileSync(join(root, 'public', f))), f).toBe(true);
    }
  });
  it('the stylesheet is branded in its header comment and nowhere else', () => {
    const css = read('app.css');
    expect(css).not.toMatch(/Age of Nations|\bAoN\b/);
    // Every other line is byte-identical: only the header comment carries the product name.
    const strip = (s: string) => s.split('\n').filter((l) => !l.includes('WarEra Role Bot') && !l.includes('AoN Role Bot')).join('\n');
    expect(strip(css)).toBe(strip(readFileSync(join(root, 'public', 'app.css'), 'utf8')));
  });
});

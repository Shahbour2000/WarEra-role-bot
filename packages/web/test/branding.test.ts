import { afterEach, describe, expect, it } from 'vitest';
import { AON_BRAND, setBrand } from '@aon/core';
import { join } from 'node:path';
import { makeApp } from './harness.js';

const PUB = join(__dirname, '..', 'public');

afterEach(() => setBrand(AON_BRAND));

const PAGES = ['/', '/app', '/static/i18n.js', '/static/app.js', '/static/common.js', '/static/landing.js'];

describe('dashboard branding (static text assets)', () => {
  it('AoN brand: assets are served byte-for-byte unchanged', async () => {
    const c = await makeApp({ guilds: [], publicDir: PUB });
    const first = await Promise.all(PAGES.map(async (u) => (await c.app.inject({ method: 'GET', url: u })).rawPayload));
    setBrand(AON_BRAND);
    const second = await Promise.all(PAGES.map(async (u) => (await c.app.inject({ method: 'GET', url: u })).rawPayload));
    first.forEach((b, i) => expect(b.equals(second[i]!)).toBe(true));
    expect(first.some((b) => b.toString('utf8').includes('Age of Nations') || b.toString('utf8').includes('AoN'))).toBe(true);   // there is wording to rebrand at all
  });
  it('WarEra brand: pages and scripts no longer name Age of Nations / AoN; fonts and images are never rewritten', async () => {
    const c = await makeApp({ guilds: [], publicDir: PUB });
    const aon = await Promise.all(PAGES.map(async (u) => (await c.app.inject({ method: 'GET', url: u })).body));
    setBrand({ game: 'WarEra', bot: 'WarEra Role Bot' });
    const war = await Promise.all(PAGES.map(async (u) => c.app.inject({ method: 'GET', url: u })));
    war.forEach((r, i) => { expect(r.statusCode).toBe(200); expect(r.body).not.toMatch(/Age of Nations|\bAoN\b/); expect(r.body.length).toBeGreaterThan(100); void aon[i]; });
    expect(war.some((r, i) => r.body !== aon[i])).toBe(true);
    expect(war[0]!.body).toContain('WarEra');
    const ico = await c.app.inject({ method: 'GET', url: '/favicon.ico' }); setBrand(AON_BRAND); const ico2 = await c.app.inject({ method: 'GET', url: '/favicon.ico' });
    expect(ico.rawPayload.equals(ico2.rawPayload)).toBe(true);                                  // binary asset: identical under both brands
  });
});

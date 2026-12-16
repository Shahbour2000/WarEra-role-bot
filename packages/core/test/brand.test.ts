import { afterEach, describe, expect, it } from 'vitest';
import { AON_BRAND, brandify, brandifyJson, getBrand, playerProfileUrl, setBrand } from '../src/index.js';

afterEach(() => setBrand(AON_BRAND));

describe('product branding', () => {
  it('default (AoN) brand leaves every string and structure byte-identical (same object returned for JSON)', () => {
    const text = 'Age of Nations — AoN Role Bot: rename your AoN company';
    expect(getBrand()).toBe(AON_BRAND); expect(brandify(text)).toBe(text);
    const json = { description: 'Link your Age of Nations account', options: [{ name: 'player', description: 'AoN name' }] };
    expect(brandifyJson(json)).toBe(json);
  });
  it('WarEra brand rewrites the game name, the bot name and the bare "AoN"; nothing else changes', () => {
    setBrand({ game: 'WarEra', bot: 'WarEra Role Bot' });
    expect(brandify('AoN Role Bot: link your Age of Nations account (AoN)')).toBe('WarEra Role Bot: link your WarEra account (WarEra)');
    expect(brandify('Caravan and Aon and AONE stay')).toBe('Caravan and Aon and AONE stay');          // word-boundary: only the exact token "AoN"
    expect(brandify('{player} — 100% ok')).toBe('{player} — 100% ok');
    expect(brandify('')).toBe('');
  });
  it('brandifyJson rewrites display strings deeply but never command/option identifiers ("name") or choice values', () => {
    setBrand({ game: 'WarEra', bot: 'WarEra Role Bot' });
    const out = brandifyJson({ name: 'link', description: 'Link your Age of Nations account', options: [{ name: 'player', type: 3, description: 'Your AoN name', choices: [{ name: 'AoN', value: 'AoN' }] }] });
    expect(out).toEqual({ name: 'link', description: 'Link your WarEra account', options: [{ name: 'player', type: 3, description: 'Your WarEra name', choices: [{ name: 'AoN', value: 'AoN' }] }] });
  });
  it('the brand can be switched back (no leakage between products in one process)', () => {
    setBrand({ game: 'X', bot: 'Y' }); expect(brandify('AoN')).toBe('X'); setBrand(AON_BRAND); expect(brandify('AoN')).toBe('AoN');
  });
  it('player page link: AoN has one (id percent-encoded); a brand without a verified page yields null, never a guess', () => {
    expect(playerProfileUrl('p 7/x')).toBe('https://app.ageofnations.world/player/p%207%2Fx');
    setBrand({ game: 'WarEra', bot: 'WarEra Role Bot', playerUrl: null }); expect(playerProfileUrl('abc')).toBeNull();
    setBrand({ game: 'X', bot: 'Y' }); expect(playerProfileUrl('abc')).toBeNull();                         // omitted => null
    setBrand({ game: 'X', bot: 'Y', playerUrl: 'https://example.test/u/{id}' }); expect(playerProfileUrl('a/b')).toBe('https://example.test/u/a%2Fb');
  });
});

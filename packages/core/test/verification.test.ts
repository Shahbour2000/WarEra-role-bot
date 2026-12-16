import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { AON_VERIFICATION, CODE_ALPHABET, VERIFICATION, WARERA_VERIFICATION, codePrefix, extractCodeCandidates, findCodeInCompanies, generateVerificationCode, getVerificationProfile, hashVerificationCode, normalizeCode, setVerificationProfile } from '../src/verification.js';
import type { VerificationProfile } from '../src/verification.js';

afterEach(() => setVerificationProfile(AON_VERIFICATION));

describe('product profiles (a process is one product; AoN is the default and stays byte-compatible)', () => {
  it('AoN default: AON- codes, 30-minute lifetime, original hash salt (pending attempts survive an upgrade)', () => {
    expect(getVerificationProfile()).toBe(AON_VERIFICATION);
    expect([codePrefix(), VERIFICATION.ttlMs]).toEqual(['AON', 30 * 60_000]);
    expect(hashVerificationCode('a1', 'AON-7K3QX9MPD2')).toBe(createHash('sha256').update('aon-verify:v1:a1:AON7K3QX9MPD2').digest('hex'));   // pinned: changing the salt would invalidate every pending AoN attempt
  });
  it('WarEra profile (owner D1): WAR- codes, 10-minute lifetime, its own salt', () => {
    setVerificationProfile(WARERA_VERIFICATION);
    expect([codePrefix(), VERIFICATION.ttlMs]).toEqual(['WAR', 10 * 60_000]);
    expect(hashVerificationCode('a1', 'WAR-7K3QX9MPD2')).toBe(createHash('sha256').update('warera-verify:v1:a1:WAR7K3QX9MPD2').digest('hex'));
  });
  it('the ticket limits are the same in both products', () => {
    expect({ c: VERIFICATION.maxChecks, i: VERIFICATION.minCheckIntervalMs, d: VERIFICATION.maxAttemptsPerDay }).toEqual({ c: 10, i: 20_000, d: 8 });
    setVerificationProfile(WARERA_VERIFICATION);
    expect(VERIFICATION.maxChecks * VERIFICATION.minCheckIntervalMs).toBeLessThan(VERIFICATION.ttlMs);       // all allowed checks fit inside the WarEra 10-minute lifetime
  });
  it("a code of the OTHER product is never recognised (an AON- token is not a WarEra code and vice versa)", () => {
    setVerificationProfile(WARERA_VERIFICATION); expect(extractCodeCandidates('Steel AON-7K3QX9MPD2')).toEqual([]);
    setVerificationProfile(AON_VERIFICATION); expect(extractCodeCandidates('Steel WAR-7K3QX9MPD2')).toEqual([]);
  });
});

describe.each<[string, VerificationProfile, string]>([['AoN', AON_VERIFICATION, 'AON'], ['WarEra', WARERA_VERIFICATION, 'WAR']])('verification codes — %s', (_n, prof, P) => {
  it(`are ${P}-<10 unambiguous characters> and effectively unique`, () => {
    setVerificationProfile(prof);
    const seen = new Set<string>(); const re = new RegExp(`^${P}-[2-9A-HJKMNP-Z]{10}$`);
    for (let i = 0; i < 2000; i++) { const c = generateVerificationCode(); expect(c).toMatch(re); expect(/[01OIL]/.test(c.slice(P.length + 1))).toBe(false); seen.add(c); }
    expect(seen.size).toBe(2000);
  });
  it('use every alphabet symbol (no stuck generator) and the injected randomness', () => {
    setVerificationProfile(prof);
    expect(generateVerificationCode(() => 0)).toBe(`${P}-2222222222`); expect(generateVerificationCode(() => CODE_ALPHABET.length - 1)).toBe(`${P}-ZZZZZZZZZZ`);
  });
  it('hash is bound to the attempt and to the code, and ignores case/spacing only', () => {
    setVerificationProfile(prof); const h = hashVerificationCode('a1', `${P}-7K3QX9MPD2`);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashVerificationCode('a1', ` ${P.toLowerCase()} 7k3qx9mpd2 `)).toBe(h);
    expect(hashVerificationCode('a2', `${P}-7K3QX9MPD2`)).not.toBe(h); expect(hashVerificationCode('a1', `${P}-7K3QX9MPD3`)).not.toBe(h);
  });
  it('extracts tokens from realistic company names', () => {
    setVerificationProfile(prof);
    expect(extractCodeCandidates(`Cairo Steel ${P}-7K3QX9MPD2`)).toEqual([`${P}-7K3QX9MPD2`]);
    expect(extractCodeCandidates(`${P.toLowerCase()} 7k3q x9mpd2 Ltd`)).toEqual([`${P}-7K3QX9MPD2`]);
    expect(extractCodeCandidates('My Company')).toEqual([]); expect(extractCodeCandidates(`${P}-7K3QX9MP`)).toEqual([]);        // too short
    expect(normalizeCode('a-b c')).toBe('ABC');
  });
  it('findCodeInCompanies: finds the code only in a real company name; rejects none / other code / other attempt; tolerant of case and spacing', () => {
    setVerificationProfile(prof);
    const id = 'att-1'; const code = `${P}-7K3QX9MPD2`; const hash = hashVerificationCode(id, code);
    expect(findCodeInCompanies(id, hash, [{ id: 'c1', name: 'Alpha' }, { id: 'c2', name: `Beta ${code}` }])).toEqual({ found: true, companyId: 'c2', companyName: `Beta ${code}` });
    expect(findCodeInCompanies(id, hash, []).found).toBe(false);
    expect(findCodeInCompanies(id, hash, [{ id: null, name: `Beta ${P}-7K3QX9MPD3` }]).found).toBe(false);
    expect(findCodeInCompanies('att-2', hash, [{ id: null, name: code }]).found).toBe(false);
    const c2 = generateVerificationCode(() => 5); const h2 = hashVerificationCode('att-9', c2);
    expect(findCodeInCompanies('att-9', h2, [{ id: '6a681e1da0e39dcd5116cdeb', name: `Steel 01 ${c2.toLowerCase()}` }]).found).toBe(true);
    expect(findCodeInCompanies('att-8', h2, [{ id: 'x', name: `Steel 01 ${c2}` }]).found).toBe(false);
  });
});

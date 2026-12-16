import { afterEach, describe, expect, it } from 'vitest';
import { AON_OFFICE_CODES, WARERA_GOVERNMENT_TITLES, WARERA_OFFICE_CODES, foreignAffairsOffice, getOfficeCodes, isKindAllowed, isMinisterialOffice, ministerialOffices, ministryKindOffice, setOfficeCodes } from '../src/index.js';

afterEach(() => setOfficeCodes(AON_OFFICE_CODES));

describe('office codes are per product (default = Age of Nations, unchanged)', () => {
  it('default (AoN): the three AoN ministries; WarEra codes are NOT ministerial; kind table and foreign-affairs office are AoN\'s', () => {
    expect(getOfficeCodes()).toBe(AON_OFFICE_CODES);
    expect([...ministerialOffices()]).toEqual(['ministerDefense', 'ministerEconomy', 'ministerForeignAffairs']);
    for (const o of ministerialOffices()) expect(isMinisterialOffice(o)).toBe(true);
    for (const o of ['president', 'vicePresident', 'congress', 'minOfDefense', 'chiefOfStaff', 'ministerHealth', 'minister', '', 'MinisterDefense']) expect(isMinisterialOffice(o), o).toBe(false);
    expect(['minister_defense', 'minister_economy', 'minister_foreign'].map(ministryKindOffice)).toEqual(['ministerDefense', 'ministerEconomy', 'ministerForeignAffairs']);
    expect(ministryKindOffice('president')).toBeUndefined(); expect(foreignAffairsOffice()).toBe('ministerForeignAffairs');
  });
});

describe('ministerial offices — WarEra (general Ministers role)', () => {
  it('the allow-list is exactly the seven WarEra government titles (owner decision: chief of staff and advisor are ministers too); president, vice president and Congress are not on it', () => {
    setOfficeCodes(WARERA_OFFICE_CODES);
    expect([...ministerialOffices()]).toEqual(['minOfDefense', 'minOfEconomy', 'minOfForeignAffairs', 'minOfInterior', 'minOfCommunication', 'chiefOfStaff', 'advisor']);
    for (const o of ['chiefOfStaff', 'advisor']) expect(isMinisterialOffice(o), o).toBe(true);
    for (const o of ['president', 'vicePresident', 'congress', 'brandNewTitle']) expect(isMinisterialOffice(o), o).toBe(false);
    expect([...WARERA_GOVERNMENT_TITLES].sort()).toEqual(['advisor', 'chiefOfStaff', 'minOfCommunication', 'minOfDefense', 'minOfEconomy', 'minOfForeignAffairs', 'minOfInterior']);
    for (const o of ministerialOffices()) expect(isMinisterialOffice(o)).toBe(true);
    for (const o of ['president', 'vicePresident', 'congress', 'ministerHealth', 'ministerDefense', 'minister', 'ministerforeignaffairs', '', 'MinisterDefense']) expect(isMinisterialOffice(o), o).toBe(false);   // exact, case-sensitive, explicit
  });
  it('each ministry-specific role kind maps to its own office; the three are distinct; foreign affairs is WarEra\'s code', () => {
    setOfficeCodes(WARERA_OFFICE_CODES);
    const table = Object.fromEntries(['minister_defense', 'minister_economy', 'minister_foreign'].map((k) => [k, ministryKindOffice(k)]));
    expect(table).toEqual({ minister_defense: 'minOfDefense', minister_economy: 'minOfEconomy', minister_foreign: 'minOfForeignAffairs' });
    expect(new Set(Object.values(table)).size).toBe(3); expect(Object.values(table).every((o) => isMinisterialOffice(o as string))).toBe(true);
    expect(foreignAffairsOffice()).toBe('minOfForeignAffairs');
  });
  it("'ministers' is a country-server (and general-server) role only; party / unit servers never get it; the ministry kinds are unchanged", () => {
    expect(isKindAllowed('country', 'ministers')).toBe(true); expect(isKindAllowed('general', 'ministers')).toBe(true);
    expect(isKindAllowed('party', 'ministers')).toBe(false); expect(isKindAllowed('military_unit', 'ministers')).toBe(false);
    for (const k of ['minister_defense', 'minister_economy', 'minister_foreign', 'president', 'vice_president', 'congress', 'government_role']) expect(isKindAllowed('country', k), k).toBe(true);
  });
});

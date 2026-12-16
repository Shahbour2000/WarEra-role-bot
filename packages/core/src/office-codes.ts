/**
 * Raw government office codes are GAME-SPECIFIC (Age of Nations: `ministerDefense`, WarEra: `minOfDefense`, ...). The shared engine never hard-codes one
 * game's codes: it asks this module. A process is one product, so the product's entry point selects its codes ONCE at startup (like the brand);
 * the default is Age of Nations, i.e. an AoN process behaves exactly as before.
 */
export interface OfficeCodes {
  /** Offices that count for the general `ministers` role (everyone holding at least one of them). */
  readonly ministerial: readonly string[];
  /** The ministry-specific role kinds and the office each one means (an administrator-supplied value for minister_foreign still wins). */
  readonly kindOffice: Readonly<Record<string, string>>;
  /** The office that may represent the country abroad besides the President and Vice President (embassy applications). */
  readonly foreignAffairs: string;
  /** Custom government positions (an administrator-defined title mapped to a role) are a WarEra feature: off for Age of Nations, which keeps its original role kinds. */
  readonly customPositions: boolean;
}

export const AON_OFFICE_CODES: OfficeCodes = {
  ministerial: ['ministerDefense', 'ministerEconomy', 'ministerForeignAffairs'],
  kindOffice: { minister_defense: 'ministerDefense', minister_economy: 'ministerEconomy', minister_foreign: 'ministerForeignAffairs' },
  foreignAffairs: 'ministerForeignAffairs',
  customPositions: false,
};

/** WarEra: `government.ministers[].title` is one of 7 fixed codes (verified on 181 real governments, probe v3). Owner decision (Stage 5b): all seven count as ministerial. */
export const WARERA_OFFICE_CODES: OfficeCodes = {
  ministerial: ['minOfDefense', 'minOfEconomy', 'minOfForeignAffairs', 'minOfInterior', 'minOfCommunication', 'chiefOfStaff', 'advisor'],
  kindOffice: { minister_defense: 'minOfDefense', minister_economy: 'minOfEconomy', minister_foreign: 'minOfForeignAffairs' },
  foreignAffairs: 'minOfForeignAffairs',
  customPositions: true,
};

let current: OfficeCodes = AON_OFFICE_CODES;
export function setOfficeCodes(c: OfficeCodes): void { current = c; }
export function getOfficeCodes(): OfficeCodes { return current; }

export const ministerialOffices = (): readonly string[] => current.ministerial;
export const isMinisterialOffice = (raw: string): boolean => current.ministerial.includes(raw);
export const ministryKindOffice = (kind: string): string | undefined => current.kindOffice[kind];
export const foreignAffairsOffice = (): string => current.foreignAffairs;
export const customPositionsEnabled = (): boolean => current.customPositions;

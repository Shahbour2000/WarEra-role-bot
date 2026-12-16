/** Neutral game-facing types and pure helpers shared by the bot, the dashboard and every game adapter (AoN, WarEra). */
import type { Membership, Affiliation, PartySummary, UnitSummary } from './roster.js';

export interface PlayerIdentity { id: string; username: string | null }
export interface ProfileCard {
  id: string; username: string | null; avatarUrl: string | null; countryId: string | null;
  level: number | null; xp: number | null; prestige: number | null;
  damage: { total: number | null; day: number | null; week: number | null; month: number | null };
  offices: string[] | null; party: Membership<Affiliation>; unit: Membership<Affiliation>;
  skills: unknown[] | null;
  joinedAt: string | null; serverTime: string | null;
}
export interface StatsCard {
  damage: { all: number | null; day: number | null; week: number | null; month: number | null };
  work: { all: number | null; day: number | null; week: number | null; month: number | null };
  trade: { all: number | null; day: number | null; week: number | null; month: number | null };
  companies: number | null;
}
/** A selectable game entity. `name` is a real game string. */
export interface EntityOption { id: string; name: string; /** https image of the entity when the API provides one (units: `logoUrl`); parties and countries expose none in any sample. */ imageUrl?: string }
export const partyOptions = (list: readonly PartySummary[]): EntityOption[] => list.filter((p) => p.name).map((p) => ({ id: p.id, name: p.name as string }));
export const unitOptions = (list: readonly UnitSummary[]): EntityOption[] => list.filter((u) => u.name).map((u) => ({ id: u.id, name: u.name as string, ...(u.logoUrl ? { imageUrl: u.logoUrl } : {}) }));
export interface HttpStats {
  requestsSent: number;
  cacheHits: number;
  dedupHits: number;
  rateLimited: number;
  errors: number;
  lastSuccessAt: number | null;
  blockedUntil: number | null;
}

import type { CitizensIndex, Fetched, GovernmentRoster, NicknameAccess, PartySummary, PlayerProfile, UnitSummary } from '@aon/core';

/** What the engine needs inside one player profile (adapters fetch only what is asked: each extra costs API budget). */
export interface ProfileOptions {
  /** Skill data for the build roles. */
  skills?: boolean;
  /** The server's country (party index for the country identity roles). */
  countryId?: string | null;
  /** Specific parties whose membership the rules look at (dedicated party servers, per-party roles). */
  partyIds?: readonly string[];
  /** Military-unit membership (and the player's role in the unit). */
  unit?: boolean;
  /** The re-read before a write: ask the game, not a cache. The player record always, and the party / unit data only where named. */
  fresh?: { party: boolean; unit: boolean };
}

/** What the sync engine needs from the game API (AonClient and the WarEra adapter satisfy this). */
export interface GameData {
  /** True when a player's lifetime damage can only grow (WarEra): a LOWER value is then untrusted, never a demotion. AoN keeps its demotion policy (false/absent). */
  readonly damageNeverDecreases?: boolean;
  /** True when the roster's office codes are a verified, fixed set (WarEra): in a COMPLETE roster the absence of a code proves the office vacant. AoN (false/absent) keeps its guard for the profile-derived Foreign Affairs code. */
  readonly governmentCodesVerified?: boolean;
  governmentRoster(countryId: string): Promise<Fetched<GovernmentRoster>>;
  /** Complete citizen list (all pages) or a non-ok result; never a partial list. */
  countryCitizens(countryId: string): Promise<Fetched<CitizensIndex>>;
  playerProfile(userId: string, opts?: ProfileOptions): Promise<Fetched<PlayerProfile>>;
  playerAllTimeDamage(userId: string): Promise<Fetched<number>>;
  /** Reads several players ahead of their turn (one request per 10), so the two calls above are answered without a request each.
   *  `need`: also read ahead their skills and the military units they are in, where the rules look at those.
   *  Optional: absent => one read per member. `rateLimited` = the request budget refused it. A player it could not read is read again on his own turn. */
  prefetchPlayers?(userIds: readonly string[], need?: { skills?: boolean; units?: boolean }): Promise<{ rateLimited: boolean }>;
  /** The parties registered under a country / the military units owned by a country (country identity roles). Optional: absent => those roles are never changed. */
  countryParties?(countryId: string): Promise<Fetched<PartySummary[]>>;
  countryUnits?(countryId: string): Promise<Fetched<UnitSummary[]>>;
  /** The owner of ONE military unit (unit-owner role of unit servers). Optional: absent => that role is never changed. `ownerId: null` = unreadable (unknown, never "not the owner"). */
  unitOwner?(unitId: string): Promise<Fetched<{ ownerId: string | null }>>;
}

/** `nick` = the member's current server nickname (null = none); `nickAccess` = whether the bot may edit it (permission / hierarchy / server owner). Both optional: absent => nickname sync reports it cannot tell. */
export type MemberRoles = { status: 'ok'; roleIds: ReadonlySet<string>; nick?: string | null; nickAccess?: NicknameAccess } | { status: 'absent' } | { status: 'error'; message: string };

/** What the sync engine needs from Discord. The discord.js adapter implements this. */
export interface DiscordGateway {
  getMemberRoles(guildId: string, userId: string): Promise<MemberRoles>;
  /** Roles the bot may assign/remove right now (Manage Roles + below its top role + not managed/@everyone). */
  assignableRoles(guildId: string): Promise<ReadonlySet<string>>;
  addRole(guildId: string, userId: string, roleId: string, reason: string): Promise<void>;
  removeRole(guildId: string, userId: string, roleId: string, reason: string): Promise<void>;
  /** M5c nickname sync (optional: absent => nickname sync reports `nickname_not_supported`, nothing else changes). */
  setNickname?(guildId: string, userId: string, nickname: string, reason: string): Promise<void>;
}

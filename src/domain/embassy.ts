import type { GovernmentSnapshot, MinisterRecord } from './organizations.js';
import type { NormalizedPlayer } from './player-profile.js';
import type { Qualification } from '../api/evidence.js';

export type EmbassyPosition = 'president' | 'vice_president' | 'foreign_affairs_minister';
export interface EmbassyEligibility { evidence: Qualification; countryId?: string; positions: EmbassyPosition[]; reason: string }
const present = (value: { evidence: { state: string; value?: unknown } }): string | undefined => value.evidence.state === 'present' && typeof value.evidence.value === 'string' ? value.evidence.value : undefined;
const ministers = (value: { evidence: { state: string; value?: unknown } }): MinisterRecord[] | undefined => value.evidence.state === 'present' && Array.isArray(value.evidence.value) ? value.evidence.value as MinisterRecord[] : undefined;

/** Uses only an explicitly fetched government response and exact official member IDs/machine title. */
export function evaluateEmbassyEligibility(player: NormalizedPlayer, government: GovernmentSnapshot): EmbassyEligibility {
  const playerId = player.playerId;
  const playerCountry = present(player.fields.countryId); const governmentCountry = present(government.fields.countryId);
  if (!playerCountry || !governmentCountry || playerCountry !== governmentCountry) return { evidence: 'unknown', positions: [], reason: 'player_government_country_missing_or_mismatched' };
  const president = present(government.fields.president); const vicePresident = present(government.fields.vicePresident); const ministerRows = ministers(government.fields.ministers);
  const positions: EmbassyPosition[] = [];
  if (president === playerId) positions.push('president');
  if (vicePresident === playerId) positions.push('vice_president');
  if (ministerRows) for (const minister of ministerRows) {
    if (present(minister.machineTitle) === 'minOfForeignAffairs' && present(minister.user) === playerId) positions.push('foreign_affairs_minister');
  }
  if (positions.length) return { evidence: 'qualifies', countryId: playerCountry, positions, reason: 'exact_current_government_identity_match' };
  if (!president || !vicePresident || !ministerRows) return { evidence: 'unknown', countryId: playerCountry, positions: [], reason: 'government_membership_data_incomplete' };
  if (ministerRows.some(row => row.machineTitle.evidence.state !== 'present' || row.user.evidence.state !== 'present')) return { evidence: 'unknown', countryId: playerCountry, positions: [], reason: 'minister_identity_data_incomplete' };
  return { evidence: 'not_qualifies', countryId: playerCountry, positions: [], reason: 'no_eligible_official_position' };
}

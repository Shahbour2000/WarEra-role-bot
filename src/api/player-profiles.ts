import { z } from 'zod';
import { WarEraClient } from './client.js';
import { FetchResult } from './evidence.js';
import { NormalizedPlayer, normalizePlayer, playerApiResponseSchema, projectRawPlayer } from '../domain/player-profile.js';

export interface PlayerProfileSnapshot {
  player: NormalizedPlayer;
  raw: Record<string, unknown>;
  fetchedAt: string;
}
export interface PlayerProfileWriter { upsert(record: PlayerProfileSnapshot): Promise<void> }

/** Fetches one player's full profile and normalizes only observed, typed fields. */
export class PlayerProfileService {
  constructor(private readonly client: WarEraClient, private readonly now: () => Date = () => new Date()) {}

  async fetch(playerId: string): Promise<FetchResult<PlayerProfileSnapshot>> {
    const response = await this.client.query('user.getUserById', { userId: playerId }, z.unknown());
    if (response.status !== 'ok') return response;
    const parsed = playerApiResponseSchema.safeParse(response.data);
    if (!parsed.success) return { status: 'incomplete', reason: 'invalid_player_profile' };
    if (parsed.data._id !== playerId) return { status: 'incomplete', reason: 'player_id_mismatch' };
    try {
      return { status: 'ok', complete: true, data: {
        player: normalizePlayer(parsed.data), raw: projectRawPlayer(parsed.data), fetchedAt: this.now().toISOString(),
      } };
    } catch { return { status: 'incomplete', reason: 'invalid_player_profile' }; }
  }

  /** Persist only a validated successful refresh; failed or incomplete reads never overwrite stored evidence. */
  async refresh(playerId: string, writer: PlayerProfileWriter): Promise<FetchResult<PlayerProfileSnapshot>> {
    const result = await this.fetch(playerId);
    if (result.status !== 'ok') return result;
    try { await writer.upsert(result.data); return result; }
    catch { return { status: 'error', message: 'profile_persistence_failed' }; }
  }
}

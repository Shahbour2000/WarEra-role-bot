import { NormalizedPlayer } from '../domain/player-profile.js';

export interface PlayerProfileRecord { player: NormalizedPlayer; raw: Record<string, unknown>; fetchedAt: string }
export interface Queryable { query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }> }

/** Independent WarEra profile upsert; game data stays global, never guild-scoped. */
export class PlayerProfileRepository {
  constructor(private readonly db: Queryable) {}

  async upsert(record: PlayerProfileRecord): Promise<void> {
    const username = record.player.fields.username.evidence;
    const usernameValue = username.state === 'present' ? username.value : null;
    await this.db.query(
      `INSERT INTO warera_player_profiles (player_id, username, normalized_profile, raw_profile, fetched_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::timestamptz)
       ON CONFLICT (player_id) DO UPDATE SET username=EXCLUDED.username,
         normalized_profile=EXCLUDED.normalized_profile, raw_profile=EXCLUDED.raw_profile,
         fetched_at=EXCLUDED.fetched_at, updated_at=now()`,
      [record.player.playerId, usernameValue, JSON.stringify(record.player), JSON.stringify(record.raw), record.fetchedAt],
    );
  }

  async get(playerId: string): Promise<PlayerProfileRecord | undefined> {
    const result = await this.db.query<{ normalized_profile: NormalizedPlayer; raw_profile: Record<string, unknown>; fetched_at: Date | string }>(
      'SELECT normalized_profile, raw_profile, fetched_at FROM warera_player_profiles WHERE player_id=$1', [playerId],
    );
    const row = result.rows[0];
    return row ? { player: row.normalized_profile, raw: row.raw_profile, fetchedAt: new Date(row.fetched_at).toISOString() } : undefined;
  }
}

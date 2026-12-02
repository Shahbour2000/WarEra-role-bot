import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PlayerProfileService } from '../src/api/player-profiles.js';
import { WarEraClient } from '../src/api/client.js';
import { SharedRateLimiter } from '../src/api/rate-limiter.js';
import { normalizePlayer, projectRawPlayer } from '../src/domain/player-profile.js';
import { PlayerProfileRepository, Queryable } from '../src/db/player-profiles.js';

const rawFixture = async () => {
  const text = await readFile(new URL('../api-smoke-results/2026-12-01T21-11-12-852Z/user.getUserById.json', import.meta.url), 'utf8');
  return (JSON.parse(text) as { result: { data: Record<string, unknown> } }).result.data;
};
const clientWith = (body: unknown) => new WarEraClient({}, {
  limiter: new SharedRateLimiter({ limit: 1000 }),
  fetcher: async () => Response.json({ result: { data: body } }),
});

describe('normalized WarEra player profiles', () => {
  it('normalizes the saved live profile fixture with explicit source paths', async () => {
    const raw = await rawFixture(); const player = normalizePlayer(raw);
    expect(player.playerId).toBe(raw._id);
    expect(player.fields.username).toMatchObject({ source: { procedure: 'user.getUserById', path: 'username' }, evidence: { state: 'present', value: raw.username } });
    expect(player.fields.countryId.evidence).toEqual({ state: 'present', value: raw.country });
    expect(player.fields.level.evidence).toEqual({ state: 'present', value: (raw.leveling as Record<string, unknown>).level });
    expect(player.fields.skills.evidence.state).toBe('present');
    expect(player.fields.militaryRank.evidence.state).toBe('present');
  });

  it('preserves missing, null, invalid and present separately without zero defaults', () => {
    const p = normalizePlayer({ _id: 'player-x', username: null, country: 42, leveling: { level: '11', xp: 0 }, dates: null });
    expect(p.fields.username.evidence).toEqual({ state: 'null' });
    expect(p.fields.countryId.evidence).toEqual({ state: 'invalid', receivedType: 'number' });
    expect(p.fields.level.evidence).toEqual({ state: 'invalid', receivedType: 'string' });
    expect(p.fields.totalXp.evidence).toEqual({ state: 'missing' });
    expect(p.fields.xp.evidence).toEqual({ state: 'present', value: 0 });
    expect(p.fields.citizenSince.evidence).toEqual({ state: 'invalid', receivedType: 'null' });
  });

  it('retains only the selected source subset and preserves invalid raw values', () => {
    const raw = { _id: 'player-x', country: null, dates: null, preferences: { locale: 'ar' }, skills: ['unexpected'] };
    const projected = projectRawPlayer(raw);
    expect(projected).toMatchObject({ _id: 'player-x', country: null, dates: null, skills: ['unexpected'] });
    expect(projected).not.toHaveProperty('preferences');
  });

  it('fetches a profile read-only and fails closed for bad shape or mismatched ID', async () => {
    const id = 'a'.repeat(24);
    const good = await new PlayerProfileService(clientWith({ _id: id, username: 'Ada' }), () => new Date('2026-12-02T00:00:00Z')).fetch(id);
    expect(good.status).toBe('ok');
    if (good.status === 'ok') expect(good.data.fetchedAt).toBe('2026-12-02T00:00:00.000Z');
    expect(await new PlayerProfileService(clientWith({ _id: 'different' })).fetch(id)).toEqual({ status: 'incomplete', reason: 'player_id_mismatch' });
    expect(await new PlayerProfileService(clientWith(null)).fetch(id)).toEqual({ status: 'incomplete', reason: 'invalid_player_profile' });
    const writer = { upsert: async () => { throw new Error('must not persist'); } };
    expect(await new PlayerProfileService(clientWith({ _id: 'different' })).refresh(id, writer)).toEqual({ status: 'incomplete', reason: 'player_id_mismatch' });
  });

  it('persists and updates normalized plus curated raw data under the WarEra player ID', async () => {
    const db = new PGlite();
    const base = await readFile(new URL('../src/db/migrations/0001_m1_foundation.sql', import.meta.url), 'utf8');
    const migration = await readFile(new URL('../src/db/migrations/0002_player_profiles.sql', import.meta.url), 'utf8');
    await db.exec(base); await db.exec(migration);
    const repository = new PlayerProfileRepository(db as unknown as Queryable);
    const id = 'player-persist';
    const first = normalizePlayer({ _id: id, username: 'First', country: 'country-1' });
    await repository.upsert({ player: first, raw: { _id: id, username: 'First' }, fetchedAt: '2026-12-01T00:00:00.000Z' });
    const service = new PlayerProfileService(clientWith({ _id: id, username: 'Second', country: null }), () => new Date('2026-12-02T00:00:00Z'));
    const refreshed = await service.refresh(id, repository);
    expect(refreshed.status).toBe('ok');
    const stored = await repository.get(id);
    expect(stored?.player.fields.username.evidence).toEqual({ state: 'present', value: 'Second' });
    expect(stored?.player.fields.countryId.evidence).toEqual({ state: 'null' });
    expect(stored?.raw).toEqual({ _id: id, username: 'Second', country: null });
    expect(stored?.fetchedAt).toBe('2026-12-02T00:00:00.000Z');
    expect(await repository.get('other-player')).toBeUndefined();
    await db.close();
  });
});

import { describe, expect, it } from 'vitest';
import { ensureProductIdentity, migrate } from '../src/index.js';
import type { Db } from '../src/index.js';
import { MIGRATIONS_DIR, emptyDb, freshDb } from './helpers.js';

const tables = async (db: Db) => (await db.query<{ t: string }>(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => r.t);
const marker = async (db: Db) => (await db.query<{ product: string }>('SELECT product FROM product_identity WHERE id = 1')).rows[0]?.product;
const migrationCount = async (db: Db) => (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations')).rows[0]!.n;

describe('database product identity guard', () => {
  it('empty database: claimed ("created"), then confirmed on the next start', async () => {
    const db = await emptyDb();
    expect(await ensureProductIdentity(db, 'warera', { adoptExisting: false })).toBe('created');
    expect(await marker(db)).toBe('warera');
    expect(await ensureProductIdentity(db, 'warera', { adoptExisting: false })).toBe('confirmed');
  });

  it('a marker of the OTHER product is refused, and the refusal changes nothing', async () => {
    const db = await emptyDb();
    await ensureProductIdentity(db, 'aon', { adoptExisting: true });
    const before = await tables(db);
    await expect(ensureProductIdentity(db, 'warera', { adoptExisting: false })).rejects.toThrow(/belongs to the "aon" product/);
    await expect(ensureProductIdentity(db, 'aon', { adoptExisting: true })).resolves.toBe('confirmed');
    expect(await tables(db)).toEqual(before);
    expect(await marker(db)).toBe('aon');
  });

  it('an existing AoN database (migrated, no marker) is REFUSED by WarEra before anything is written — no marker table, no migration', async () => {
    const db = await freshDb();                                   // migrations applied, no product marker: what a pre-marker AoN database looks like
    const before = await tables(db); const migs = await migrationCount(db);
    await expect(ensureProductIdentity(db, 'warera', { adoptExisting: false })).rejects.toThrow(/already holds tables/);
    expect(await tables(db)).toEqual(before);                      // the refused start created NO product_identity table (transactional claim rolled back)
    expect(before).not.toContain('product_identity');
    expect(await migrationCount(db)).toBe(migs);
  });

  it('WarEra never runs migrations on an AoN database: the guard throws before migrate() would run', async () => {
    const db = await freshDb();
    const migs = await migrationCount(db);
    const start = async () => { await ensureProductIdentity(db, 'warera', { adoptExisting: false }); await migrate(db, MIGRATIONS_DIR); };
    await expect(start()).rejects.toThrow(/Refusing to start/);
    expect(await migrationCount(db)).toBe(migs);
  });

  it('AoN adopts its own pre-marker database (adoptExisting) and from then on WarEra is refused by the marker', async () => {
    const db = await freshDb();
    expect(await ensureProductIdentity(db, 'aon', { adoptExisting: true })).toBe('adopted');
    expect(await marker(db)).toBe('aon');
    expect(await ensureProductIdentity(db, 'aon', { adoptExisting: true })).toBe('confirmed');
    await expect(ensureProductIdentity(db, 'warera', { adoptExisting: false })).rejects.toThrow(/belongs to the "aon" product/);
  });

  it('an unmarked database with foreign tables but NO migration history is not "empty": WarEra refuses, AoN may adopt', async () => {
    const db = await emptyDb();
    await db.query('CREATE TABLE somebody_elses_data (id int)');
    await expect(ensureProductIdentity(db, 'warera', { adoptExisting: false })).rejects.toThrow(/already holds tables/);
    expect(await tables(db)).toEqual(['somebody_elses_data']);
    expect(await ensureProductIdentity(db, 'aon', { adoptExisting: true })).toBe('adopted');
  });

  it('a database holding only an EMPTY schema_migrations table counts as empty (interrupted first start)', async () => {
    const db = await emptyDb();
    await db.query(`CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    expect(await ensureProductIdentity(db, 'warera', { adoptExisting: false })).toBe('created');
  });

  it('an unmarked database whose schema_migrations has rows is populated even if no other table exists', async () => {
    const db = await emptyDb();
    await db.query(`CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    await db.query(`INSERT INTO schema_migrations (name, checksum) VALUES ('0001_x.sql', 'x')`);
    await expect(ensureProductIdentity(db, 'warera', { adoptExisting: false })).rejects.toThrow(/already holds tables/);
  });

  it('two processes claiming the same empty database at once: exactly one product wins, the other is refused, the marker names the winner', async () => {
    const db = await emptyDb();
    const results = await Promise.allSettled([ensureProductIdentity(db, 'aon', { adoptExisting: true }), ensureProductIdentity(db, 'warera', { adoptExisting: false })]);
    const won = results.filter((r) => r.status === 'fulfilled'); const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1); expect(lost).toHaveLength(1);
    const winner = results[0]!.status === 'fulfilled' ? 'aon' : 'warera';
    expect(await marker(db)).toBe(winner);
    expect(String((lost[0] as PromiseRejectedResult).reason)).toMatch(/belongs to the|claimed by/);
  });

  it('two processes of the SAME product starting together both succeed (one creates, one confirms)', async () => {
    const db = await emptyDb();
    const r = await Promise.all([ensureProductIdentity(db, 'warera', { adoptExisting: false }), ensureProductIdentity(db, 'warera', { adoptExisting: false })]);
    expect([...r].sort()).toEqual(['confirmed', 'created']);
  });

  it('refusal messages never contain connection-string material', async () => {
    const db = await freshDb();
    const e = await ensureProductIdentity(db, 'warera', { adoptExisting: false }).catch((x: Error) => x.message);
    expect(String(e)).not.toMatch(/postgres(ql)?:\/\/|password|token/i);
  });
});

import { describe, expect, it } from 'vitest';
import { createPgDb, ensureProductIdentity } from '../src/index.js';

/**
 * Real multi-connection concurrency of the product-identity claim. Needs a real PostgreSQL server (PGlite is a single connection, so it can
 * only serialize in-process): set TEST_DATABASE_URL to a superuser URL. Without it these tests are SKIPPED (visible as skipped, never as passed).
 */
const url = process.env['TEST_DATABASE_URL'];
const run = url ? describe : describe.skip;

async function freshUrl(): Promise<{ url: string; drop: () => Promise<void> }> {
  const admin = createPgDb(url!, { max: 1 });
  const name = `pid_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const u = new URL(url!); u.pathname = `/${name}`;
  return { url: u.toString(), drop: async () => { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin.close(); } };
}

run('product identity claim on a real PostgreSQL server (separate connections)', () => {
  it('AoN and WarEra racing for one EMPTY database from separate pools: exactly one wins; the marker names the winner; no half-created state', async () => {
    const d = await freshUrl();
    const a = createPgDb(d.url, { max: 2 }); const w = createPgDb(d.url, { max: 2 });
    try {
      for (let i = 0; i < 1; i++) {
        const res = await Promise.allSettled([ensureProductIdentity(a, 'aon', { adoptExisting: true }), ensureProductIdentity(w, 'warera', { adoptExisting: false })]);
        expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        const winner = res[0]!.status === 'fulfilled' ? 'aon' : 'warera';
        const row = (await a.query<{ product: string }>('SELECT product FROM product_identity WHERE id = 1')).rows;
        expect(row).toEqual([{ product: winner }]);
      }
    } finally { await a.close(); await w.close(); await d.drop(); }
  });

  it('eight WarEra processes starting at once on an empty database: all succeed, exactly one "created"', async () => {
    const d = await freshUrl();
    const pools = Array.from({ length: 8 }, () => createPgDb(d.url, { max: 1 }));
    try {
      const r = await Promise.all(pools.map((p) => ensureProductIdentity(p, 'warera', { adoptExisting: false })));
      expect(r.filter((x) => x === 'created')).toHaveLength(1);
      expect(r.filter((x) => x === 'confirmed')).toHaveLength(7);
    } finally { await Promise.all(pools.map((p) => p.close())); await d.drop(); }
  });

  it('a refused start on a populated unmarked database leaves NO product_identity table behind (real DDL rollback)', async () => {
    const d = await freshUrl();
    const db = createPgDb(d.url, { max: 2 });
    try {
      await db.query('CREATE TABLE guilds (guild_id text PRIMARY KEY)');
      await expect(ensureProductIdentity(db, 'warera', { adoptExisting: false })).rejects.toThrow(/already holds tables/);
      const t = (await db.query<{ t: string }>(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).rows.map((x) => x.t);
      expect(t).toEqual(['guilds']);
    } finally { await db.close(); await d.drop(); }
  });
});

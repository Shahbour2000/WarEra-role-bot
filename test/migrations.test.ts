import { describe, expect, it } from 'vitest';
import { applyMigrations, MigrationClient, MigrationPool } from '../src/db/migrate.js';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

class FakeClient implements MigrationClient {
  rows: Array<Record<string, unknown>> = [];
  calls: Array<{ sql: string; params?: unknown[] }> = [];
  async query(sql: string, params?: unknown[]) {
    this.calls.push(params === undefined ? { sql } : { sql, params });
    if (sql === 'SELECT name, checksum FROM warera_schema_migrations') return { rows: this.rows };
    if (sql.startsWith('INSERT INTO warera_schema_migrations')) this.rows.push({ name: params?.[0], checksum: params?.[1] });
    return { rows: [] };
  }
}
const poolWith = (client: FakeClient): MigrationPool => ({ connect: async () => client });
describe('independent migration runner', () => {
  it('applies a migration transactionally and skips it on the next run', async () => {
    const client = new FakeClient(); const migrations = [{ name: '0001_base.sql', sql: 'CREATE TABLE warera_test(id text);' }];
    expect(await applyMigrations(poolWith(client), migrations)).toEqual(['0001_base.sql']);
    expect(await applyMigrations(poolWith(client), migrations)).toEqual([]);
    expect(client.calls.filter(c => c.sql === 'BEGIN')).toHaveLength(1);
    expect(client.calls.filter(c => c.sql === 'COMMIT')).toHaveLength(1);
  });
  it('refuses to alter a migration that has already been applied', async () => {
    const client = new FakeClient(); const migration = { name: '0001_base.sql', sql: 'CREATE TABLE old();' };
    await applyMigrations(poolWith(client), [migration]);
    await expect(applyMigrations(poolWith(client), [{ ...migration, sql: 'CREATE TABLE changed();' }])).rejects.toThrow('checksum mismatch');
  });
  it('executes the WarEra foundation SQL in an isolated in-memory PostgreSQL-compatible database', async () => {
    const db = new PGlite();
    const sql = await readFile(new URL('../src/db/migrations/0001_m1_foundation.sql', import.meta.url), 'utf8');
    await db.exec(sql); await db.exec(sql);
    const result = await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
    const tables = result.rows.map(row => row.table_name);
    expect(tables).toEqual(expect.arrayContaining(['warera_guilds', 'warera_global_links', 'warera_guild_memberships', 'warera_web_sessions', 'warera_audit_events', 'warera_sync_jobs']));
    await db.close();
  });
});

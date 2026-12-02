import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

export interface MigrationClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  release?(): void;
}
export interface MigrationPool { connect(): Promise<MigrationClient> }
export interface MigrationFile { name: string; sql: string }
const lockKey = 'warera-role-bot:migrations:v1';

export async function loadMigrations(directory: string): Promise<MigrationFile[]> {
  const names = (await readdir(directory)).filter(n => /^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  return Promise.all(names.map(async name => ({ name, sql: await readFile(path.join(directory, name), 'utf8') })));
}

export async function applyMigrations(pool: MigrationPool, migrations: readonly MigrationFile[]): Promise<string[]> {
  const client = await pool.connect();
  const appliedNow: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [lockKey]);
    await client.query('CREATE TABLE IF NOT EXISTS warera_schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const existingRows = await client.query('SELECT name, checksum FROM warera_schema_migrations');
    const existing = new Map(existingRows.rows.map(row => [String(row.name), String(row.checksum)]));
    for (const migration of migrations) {
      const checksum = createHash('sha256').update(migration.sql).digest('hex');
      const prior = existing.get(migration.name);
      if (prior) {
        if (prior !== checksum) throw new Error(`Applied migration checksum mismatch: ${migration.name}`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query('INSERT INTO warera_schema_migrations(name, checksum) VALUES ($1, $2)', [migration.name, checksum]);
        await client.query('COMMIT');
        appliedNow.push(migration.name);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    return appliedNow;
  } finally {
    try { await client.query('SELECT pg_advisory_unlock(hashtext($1))', [lockKey]); } finally { client.release?.(); }
  }
}

export async function migrateFromEnvironment(): Promise<string[]> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
  try { return await applyMigrations(pool as unknown as MigrationPool, await loadMigrations(path.resolve('src/db/migrations'))); }
  finally { await pool.end(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(decodeURIComponent(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, '$1'))) {
  migrateFromEnvironment().then(names => console.log(JSON.stringify({ applied: names }))).catch(error => { console.error(error instanceof Error ? error.message : 'Migration failed'); process.exitCode = 1; });
}


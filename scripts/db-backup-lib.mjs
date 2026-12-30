// Backup / restore of the bot database (schema "public") with pg_dump / pg_restore. Needs client tools at least as new as the server.
// Credentials go to the tools through PG* environment variables, never on the command line.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

/** Login tokens are disposable: the table is restored empty and everybody signs in again. */
export const SKIPPED_DATA = ['dashboard_sessions'];
const EMPTY_DIGEST = createHash('md5').update('').digest('hex');

export function pgEnv(url, extra = {}) {
  const u = new URL(url);
  // `ssl=no-verify` is node-postgres only; libpq calls the same thing sslmode=require.
  const ssl = u.searchParams.get('sslmode') ?? (u.searchParams.get('ssl') || extra.DATABASE_SSL === 'true' ? 'require' : '');
  return { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)), ...(ssl ? { PGSSLMODE: ssl } : {}) };
}
function run(bin, args, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => reject(new Error(`${bin}: ${e.message}`)));
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${bin} failed (${code}): ${err.trim().slice(-600)}`))));
  });
}
const sha256 = (file) => new Promise((resolve, reject) => {
  const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});
async function connect(url, env) {
  const c = new pg.Client({ connectionString: url, ...(env.DATABASE_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}) });
  await c.connect(); return c;
}
/** What a correct restore must reproduce. */
async function fingerprint(c) {
  const names = async (sql) => (await c.query(sql)).rows.map((r) => r.n);
  const tables = await names(`SELECT tablename AS n FROM pg_tables WHERE schemaname='public' ORDER BY 1`);
  // Both sides must print dates the same way, whatever the server's defaults are.
  await c.query(`SET TimeZone = 'UTC'`); await c.query(`SET DateStyle = 'ISO, YMD'`);
  const rows = {}; const content = {};
  for (const t of tables) {
    // One digest per table over its sorted row digests: equal counts with different values must not pass.
    const r = (await c.query(`SELECT count(*) AS n, md5(coalesce(string_agg(h, '' ORDER BY h), '')) AS d FROM (SELECT md5(x::text) AS h FROM public."${t}" x) s`)).rows[0];
    rows[t] = Number(r.n); content[t] = r.d;
  }
  return {
    rows,
    content,
    migrations: tables.includes('schema_migrations') ? await names(`SELECT name || ':' || checksum AS n FROM public.schema_migrations ORDER BY 1`) : [],
    indexes: await names(`SELECT indexname AS n FROM pg_indexes WHERE schemaname='public' ORDER BY 1`),
    triggers: await names(`SELECT c.relname || '.' || t.tgname AS n FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='public' AND NOT t.tgisinternal ORDER BY 1`),
    constraints: await names(`SELECT c.conname || ':' || c.contype::text AS n FROM pg_constraint c JOIN pg_namespace s ON s.oid=c.connamespace WHERE s.nspname='public' ORDER BY 1`),
  };
}

export async function backup({ url, dir, env = process.env, now = new Date() }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `warera-${stamp}.dump`); const manifestFile = `${file}.json`;
  const c = await connect(url, env);
  try {
    // One snapshot for the counts AND the dump, so a running bot cannot make them disagree.
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (await c.query('SELECT pg_export_snapshot() AS s')).rows[0].s;
    const expected = await fingerprint(c);
    for (const t of SKIPPED_DATA) if (t in expected.rows) { expected.rows[t] = 0; expected.content[t] = EMPTY_DIGEST; }
    try {
      await run('pg_dump', ['--format=custom', '--schema=public', '--no-owner', '--no-privileges', `--snapshot=${snapshot}`,
        ...SKIPPED_DATA.map((t) => `--exclude-table-data=public.${t}`), `--file=${file}`], pgEnv(url, env));
    } catch (e) { rmSync(file, { force: true }); throw e; }
    chmodSync(file, 0o600);
    writeFileSync(manifestFile, JSON.stringify({ createdAt: now.toISOString(), sha256: await sha256(file), expected }, null, 2), { mode: 0o600 });
    return { file, manifestFile, expected };
  } finally { await c.query('ROLLBACK').catch(() => undefined); await c.end(); }
}

/** Restores into an EMPTY database only. Nothing is ever dropped or cleaned. */
export async function restore({ url, file, env = process.env }) {
  const manifest = JSON.parse(readFileSync(`${file}.json`, 'utf8'));
  if (await sha256(file) !== manifest.sha256) throw new Error('the dump does not match its manifest (sha256)');
  let c = await connect(url, env);
  try {
    const found = (await c.query(`SELECT (SELECT count(*) FROM pg_class r JOIN pg_namespace s ON s.oid=r.relnamespace WHERE s.nspname='public')
      + (SELECT count(*) FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public') AS n`)).rows[0].n;
    if (Number(found) !== 0) throw new Error('the target database is not empty: restore only into a NEW database');
  } finally { await c.end(); }
  // The dump of schema "public" may carry CREATE SCHEMA public, which every new database already has: leave that one entry out.
  const list = `${file}.restore-list`;
  const toc = await run('pg_restore', ['--list', file], process.env);
  writeFileSync(list, toc.split('\n').filter((l) => !/ SCHEMA - public /.test(l)).join('\n'), { mode: 0o600 });
  try {
    const target = pgEnv(url, env);
    await run('pg_restore', ['--exit-on-error', '--single-transaction', '--no-owner', '--no-privileges', `--use-list=${list}`, `--dbname=${target.PGDATABASE}`, file], target);
  } finally { rmSync(list, { force: true }); }
  c = await connect(url, env);
  try {
    const actual = await fingerprint(c);
    const problems = Object.keys(manifest.expected).filter((k) => JSON.stringify(sorted(actual[k])) !== JSON.stringify(sorted(manifest.expected[k])));
    return { ok: problems.length === 0, problems, rows: actual.rows };
  } finally { await c.end(); }
}
const sorted = (v) => (Array.isArray(v) ? [...v].sort() : Object.fromEntries(Object.entries(v).sort()));

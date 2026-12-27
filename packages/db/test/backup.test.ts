import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPgDb, migrate } from '../src/index.js';
// @ts-expect-error plain JavaScript operator script
import { backup, restore } from '../../../scripts/db-backup-lib.mjs';
import { MIGRATIONS_DIR, addGuild } from './helpers.js';

const admin = process.env['TEST_DATABASE_URL'];
const hasTools = (() => { try { execFileSync('pg_dump', ['--version']); return true; } catch { return false; } })();

/** Needs a real server: TEST_DATABASE_URL=postgres://... (superuser) and pg_dump / pg_restore on PATH. */
describe.skipIf(!admin || !hasTools)('backup and restore rehearsal', () => {
  it('a restored database matches the source, keeps its guards, and a non-empty target is refused', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'warera-bk-'));
    const root = createPgDb(admin!, { max: 1 });
    const names = [`bk_src_${process.pid}`, `bk_dst_${process.pid}`];
    const url = (n: string) => { const u = new URL(admin!); u.pathname = `/${n}`; return u.toString(); };
    try {
      for (const n of names) await root.query(`CREATE DATABASE ${n}`);
      const src = createPgDb(url(names[0]!));
      await migrate(src, MIGRATIONS_DIR);
      await addGuild(src, '100000000000000001');
      await src.query(`INSERT INTO global_links (discord_user_id, player_id, method) VALUES ('2','P','company_verified')`);
      await src.query(`INSERT INTO audit_events (guild_id, action, details) VALUES ('100000000000000001','x','{"a":"مصر"}')`);
      await src.query(`INSERT INTO dashboard_sessions (token_hash, discord_user_id, username, access_token_enc, csrf_token, expires_at) VALUES ('h','2','u','e','c',now())`);
      await src.close();
      const made = await backup({ url: url(names[0]!), dir });
      expect(await restore({ url: url(names[1]!), file: made.file })).toMatchObject({ ok: true, problems: [] });
      const dst = createPgDb(url(names[1]!));
      expect((await dst.query(`SELECT details->>'a' AS a FROM audit_events`)).rows).toEqual([{ a: 'مصر' }]);
      expect((await dst.query(`SELECT * FROM dashboard_sessions`)).rows).toEqual([]);
      await expect(dst.query('DELETE FROM audit_events')).rejects.toThrow(/append-only/);
      expect((await migrate(dst, MIGRATIONS_DIR)).applied).toEqual([]);
      await dst.close();
      await expect(restore({ url: url(names[1]!), file: made.file })).rejects.toThrow(/not empty/);
    } finally {
      for (const n of names) await root.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`).catch(() => undefined);
      await root.close(); rmSync(dir, { recursive: true, force: true });
    }
  });
});

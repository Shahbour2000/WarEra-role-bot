import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addCustomPosition, audit, createPgDb, enqueueVerificationEvent, forceLink, migrate, type Db } from '../src/index.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
// @ts-expect-error plain JavaScript operator script
import { backup, restore } from '../../../scripts/db-backup-lib.mjs';
import { MIGRATIONS_DIR, addGuild } from './helpers.js';

const admin = process.env['TEST_DATABASE_URL'];
const hasTools = (() => { try { execFileSync('pg_dump', ['--version']); return true; } catch { return false; } })();

// CI sets this so that a missing server or missing client tools fail the job instead of skipping it.
const required = process.env['REQUIRE_RESTORE_REHEARSAL'] === '1';
it.runIf(required)('the rehearsal has a server and the client tools', () => { expect({ server: !!admin, tools: hasTools }).toEqual({ server: true, tools: true }); });

setOfficeCodes(WARERA_OFFICE_CODES);   // custom positions are a WarEra feature
const GUILD = '100000000000000001';
const tablesOf = async (db: Db) => (await db.query<{ n: string }>(`SELECT tablename AS n FROM pg_tables WHERE schemaname='public' ORDER BY 1`)).rows.map((r) => r.n);
const dumpRows = async (db: Db, table: string) => (await db.query<{ j: string }>(`SELECT to_jsonb(x)::text AS j FROM public."${table}" x ORDER BY 1`)).rows.map((r) => r.j);
const definitions = async (db: Db) => (await db.query<{ d: string }>(`
  SELECT pg_get_functiondef(p.oid) AS d FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public'
  UNION ALL SELECT indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1`)).rows.map((r) => r.d);

/** Needs a real server: TEST_DATABASE_URL=postgres://... (superuser) and pg_dump / pg_restore on PATH. */
describe.skipIf(!admin || !hasTools)('backup and restore rehearsal', () => {
  it('a restored database matches the source, keeps its guards, and a non-empty target is refused', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'warera-bk-'));
    const root = createPgDb(admin!, { max: 1 });
    const names = [`bk_src_${process.pid}`, `bk_dst_${process.pid}`, `bk_bad_${process.pid}`];
    const url = (n: string) => { const u = new URL(admin!); u.pathname = `/${n}`; return u.toString(); };
    try {
      for (const n of names) await root.query(`CREATE DATABASE ${n}`);
      const src = createPgDb(url(names[0]!));
      await migrate(src, MIGRATIONS_DIR);
      await addGuild(src, GUILD);
      await src.query(`UPDATE guilds SET community_type='country' WHERE guild_id=$1`, [GUILD]);
      await src.query(`INSERT INTO global_links (discord_user_id, player_id, method) VALUES ('2','P','company_verified')`);
      await src.query(`INSERT INTO audit_events (guild_id, action, details) VALUES ('100000000000000001','x','{"a":"مصر"}')`);
      // Rows written through the application's own code, so the guards and triggers have run on them.
      expect(await forceLink(src, { guildId: GUILD, adminId: '9', discordUserId: '3', playerId: 'Q', username: 'أحمد' })).toMatchObject({ ok: true });
      expect(await addCustomPosition(src, { guildId: GUILD, title: 'advisor', label: 'مستشار الأمن', discordRoleId: '200000000000000001', createdByBot: false, actor: '9' })).toMatchObject({ ok: true });
      await enqueueVerificationEvent(src, { guildId: GUILD, kind: 'verified', discordUserId: '3', playerId: 'Q', playerUsername: 'أحمد' });
      await audit(src, { guildId: GUILD, actor: '9', action: 'rehearsal', details: { n: 1.5, at: null } });
      await src.query(`INSERT INTO dashboard_sessions (token_hash, discord_user_id, username, access_token_enc, csrf_token, expires_at) VALUES ('h','2','u','e','c',now())`);
      const tables = await tablesOf(src);
      const before = new Map<string, string[]>();
      for (const n of tables) before.set(n, n === 'dashboard_sessions' ? [] : await dumpRows(src, n));
      const defs = await definitions(src);
      await src.close();
      const made = await backup({ url: url(names[0]!), dir });
      expect(await restore({ url: url(names[1]!), file: made.file })).toMatchObject({ ok: true, problems: [] });
      const dst = createPgDb(url(names[1]!));
      expect((await dst.query(`SELECT details->>'a' AS a FROM audit_events WHERE action='x'`)).rows).toEqual([{ a: 'مصر' }]);
      expect((await dst.query(`SELECT * FROM dashboard_sessions`)).rows).toEqual([]);
      expect(await tablesOf(dst)).toEqual(tables);
      for (const n of tables) expect(await dumpRows(dst, n), n).toEqual(before.get(n));
      expect(await definitions(dst)).toEqual(defs);
      await expect(dst.query('DELETE FROM audit_events')).rejects.toThrow(/append-only/);
      // The restored guards still work on new writes: one game account per Discord account, and the search-key trigger finds its function.
      await expect(dst.query(`INSERT INTO global_links (discord_user_id, player_id, method) VALUES ('4','Q','company_verified')`)).rejects.toThrow(/global_links_active_player/);
      await dst.query(`INSERT INTO verification_log_events (guild_id, kind, player_username) VALUES ($1,'verified','إِيمَان')`, [GUILD]);
      expect((await dst.query(`SELECT 1 FROM verification_log_events WHERE search_key='ايمان'`)).rows.length).toBeGreaterThan(0);
      expect((await migrate(dst, MIGRATIONS_DIR)).applied).toEqual([]);
      await dst.close();
      // Same row count, one changed value: the restore must say so.
      const manifest = JSON.parse(readFileSync(made.manifestFile, 'utf8'));
      manifest.expected.content['guilds'] = '0'.repeat(32);
      writeFileSync(made.manifestFile, JSON.stringify(manifest));
      expect(await restore({ url: url(names[2]!), file: made.file })).toMatchObject({ ok: false, problems: ['content'] });
      await expect(restore({ url: url(names[1]!), file: made.file })).rejects.toThrow(/not empty/);
    } finally {
      for (const n of names) await root.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`).catch(() => undefined);
      await root.close(); rmSync(dir, { recursive: true, force: true });
    }
  });
});

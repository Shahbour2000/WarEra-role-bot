import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addRoleMapping, ensureGuild, listRoleMappings, migrate } from '../src/index.js';
import { MIGRATIONS_DIR, emptyDb, freshDb } from './helpers.js';

const upTo = (last: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-')); mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('.sql') && n <= last)) copyFileSync(join(MIGRATIONS_DIR, f), join(dir, f));
  return dir;
};

describe('migration 0026 — unit_owner role kind', () => {
  it('is purely additive on top of 0025: existing rows unchanged, the new kind becomes accepted, an invalid kind is still rejected, re-running does nothing', async () => {
    const db = await emptyDb(); const staged = await migrate(db, upTo('0025_custom_government_positions.sql'));
    expect(staged.applied[staged.applied.length - 1]).toBe('0025_custom_government_positions.sql');
    await ensureGuild(db, 'A', 'Guild A');
    for (const [kind, role, ref] of [['president', '100001', ''], ['unit_leader', '100002', 'u1'], ['country_unit_owner', '100003', 'u2']] as const) {
      await db.query('INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,$2,$3,$4)', ['A', kind, ref, role]);
    }
    await expect(db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A','unit_owner','u1','100004')`)).rejects.toThrow();   // not allowed before 0026
    const before = (await db.query('SELECT id, guild_id, kind, game_ref, discord_role_id, created_at FROM role_mappings ORDER BY id')).rows;

    const res = await migrate(db, MIGRATIONS_DIR); expect(res.applied).toEqual(['0026_unit_owner_role.sql', '0027_vacant_positions.sql', '0028_custom_position_country.sql', '0029_role_log.sql', '0030_embassy_log.sql']);
    expect((await db.query('SELECT id, guild_id, kind, game_ref, discord_role_id, created_at FROM role_mappings ORDER BY id')).rows).toEqual(before);
    await db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A','unit_owner','u1','100004')`);                                    // accepted now
    await expect(db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A','not_a_kind','x','100005')`)).rejects.toThrow();      // still guarded
    expect((await migrate(db, MIGRATIONS_DIR)).applied).toEqual([]);
  });

  it('every kind the application knows is accepted by the database constraint (code and schema cannot drift apart)', async () => {
    const db = await freshDb(); await ensureGuild(db, 'A', 'Guild A');
    const { ROLE_KINDS } = await import('../src/guild-repo.js');
    let n = 100000;
    for (const kind of ROLE_KINDS.filter((k) => k !== 'government_custom')) {      // government_custom has its own reference rules (covered by custom-positions.test.ts)
      const ref = `ref-${kind}`;
      await db.query('INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,$2,$3,$4)', ['A', kind, ref, String(++n)]).catch((e: Error) => { throw new Error(`kind "${kind}" rejected by the schema: ${e.message}`); });
    }
  });

  it('addRoleMapping stores unit_owner with and without an explicit unit; a second role for the same unit is a separate mapping', async () => {
    const db = await freshDb(); await ensureGuild(db, 'A', 'Guild A');
    expect(await addRoleMapping(db, { guildId: 'A', kind: 'unit_owner', gameRef: '65f000000000000000000001', discordRoleId: '100010', actor: null })).toMatchObject({ ok: true });
    expect(await addRoleMapping(db, { guildId: 'A', kind: 'unit_owner', discordRoleId: '100011', actor: null })).toMatchObject({ ok: true });
    const kinds = (await listRoleMappings(db, 'A')).filter((m) => m.kind === 'unit_owner').map((m) => [m.gameRef, m.discordRoleId]);
    expect(kinds.sort()).toEqual([['', '100011'], ['65f000000000000000000001', '100010']].sort());
  });
});

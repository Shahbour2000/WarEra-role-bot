import { cpSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audit, getRoleLog, migrate, pendingEmbassyEvents, pendingRoleChanges, setRoleLog } from '../src/index.js';
import { MIGRATIONS_DIR, addGuild, emptyDb } from './helpers.js';

const G = '100000001';
const later = () => new Date(Date.now() + 60_000);

describe('migration 0029 on top of 0028 with data', () => {
  it('leaves existing rows alone, starts switched off, and refuses "on" without a channel', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aon-0029-'));
    for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x < '0029')) cpSync(join(MIGRATIONS_DIR, f), join(dir, f));
    const db = await emptyDb(); await migrate(db, dir); await addGuild(db, G);
    await audit(db, { guildId: G, actor: null, action: 'sync.roles_changed', target: '7', details: { added: ['1'], removed: [] } });
    const rows = async () => (await db.query('SELECT id, guild_id, action, target, details FROM audit_events ORDER BY id')).rows;
    const before = await rows();
    expect((await migrate(db, MIGRATIONS_DIR)).applied).toContain('0029_role_log.sql');
    expect(await rows()).toEqual(before);
    expect(await getRoleLog(db, G)).toEqual({ enabled: false, channelId: null });
    await expect(db.query('UPDATE guilds SET role_log_after=0 WHERE guild_id=$1', [G])).rejects.toThrow(/guilds_rlog_required_chk/);
    // switching on does not replay what happened before
    await setRoleLog(db, { guildId: G, enabled: true, channelId: '555555', actor: '9' });
    expect(await pendingRoleChanges(db, G, { before: later(), limit: 10 })).toEqual([]);
  });
});

describe('migration 0030 and the embassy log switch', () => {
  it('is additive, off by default, independent of the role log, and starts from now', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aon-0030-'));
    for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x < '0030')) cpSync(join(MIGRATIONS_DIR, f), join(dir, f));
    const db = await emptyDb(); await migrate(db, dir); await addGuild(db, G);
    await setRoleLog(db, { guildId: G, enabled: true, channelId: '555555', actor: '9' });
    await audit(db, { guildId: G, actor: '9', action: 'embassy.removed', target: 'e1', details: {} });
    expect((await migrate(db, MIGRATIONS_DIR)).applied).toContain('0030_embassy_log.sql');
    expect(await getRoleLog(db, G)).toEqual({ enabled: true, channelId: '555555' });
    expect(await getRoleLog(db, G, 'embassies')).toEqual({ enabled: false, channelId: null });
    await setRoleLog(db, { guildId: G, enabled: true, channelId: '666666', actor: '9' }, 'embassies');
    expect(await pendingEmbassyEvents(db, G, { before: later(), limit: 10 })).toEqual([]);
    expect(await getRoleLog(db, G)).toEqual({ enabled: true, channelId: '555555' });
  });
});

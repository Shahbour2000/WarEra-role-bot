import { describe, expect, it } from 'vitest';

import { addRoleMapping, getApprovalSettings, getGuildConfig, getRoleLog, listAdminRoles, listRoleMappings, updateGuildSettings } from '@aon/db';
import { handleCommand } from '../src/index.js';
import { botSetup, inv } from './bot-harness.js';

describe('/setup approval', () => {
  it('turns embassy approval on and off, and /setup status reports it', async () => {
    const { deps } = await botSetup();
    const on = inv({ group: 'setup', sub: 'approval', admin: true, str: { kind: 'embassy', state: 'on' } });
    await handleCommand(deps, on.i);
    expect(on.last().content).toBe('Saved: embassy applications now wait for a reviewer.');
    expect((await getApprovalSettings(deps.db, 'A'))!.embassyApprovalRequired).toBe(true);

    const status = inv({ group: 'setup', sub: 'status', admin: true });
    await handleCommand(deps, status.i);
    expect(status.last().content).toContain('embassy — a reviewer approves');

    const off = inv({ group: 'setup', sub: 'approval', admin: true, str: { kind: 'embassy', state: 'off' } });
    await handleCommand(deps, off.i);
    expect(off.last().content).toBe('Saved: embassy applications are approved automatically.');
    expect((await getApprovalSettings(deps.db, 'A'))!.embassyApprovalRequired).toBe(false);
  });

  it('leaves citizenship alone when embassy is changed, and refuses a caller without Manage Server', async () => {
    const { deps } = await botSetup();
    const before = (await getApprovalSettings(deps.db, 'A'))!;
    await handleCommand(deps, inv({ group: 'setup', sub: 'approval', admin: true, str: { kind: 'embassy', state: 'on' } }).i);
    expect((await getApprovalSettings(deps.db, 'A'))!.citizenshipApprovalRequired).toBe(before.citizenshipApprovalRequired);

    const denied = inv({ group: 'setup', sub: 'approval', admin: false, str: { kind: 'embassy', state: 'on' } });
    await handleCommand(deps, denied.i);
    expect(denied.last().content).toContain('Manage Server');
  });

  it('answers with the usage line when the options are missing', async () => {
    const { deps } = await botSetup();
    const bad = inv({ group: 'setup', sub: 'approval', admin: true, str: {} });
    await handleCommand(deps, bad.i);
    expect(bad.last().content).toContain('/setup approval kind:');
  });
});

describe('/setup panel', () => {
  const publisher = { send: async () => ({ channelId: 'c1', messageId: 'm1' }), edit: async () => true, remove: async () => undefined };

  it('says both panels have no channel yet on a server that was never set up', async () => {
    const { deps } = await botSetup();
    const i = inv({ group: 'setup', sub: 'panel', admin: true, str: {} });
    await handleCommand({ ...deps, panelPublisher: publisher as never }, i.i);
    const content = i.last().content;
    expect(content).toContain('Verification panel');
    expect(content).toContain('Embassy panel');
    expect(content).toContain('it has no channel yet');
  });

  it('only publishes the panel that was asked for', async () => {
    const { deps } = await botSetup();
    const i = inv({ group: 'setup', sub: 'panel', admin: true, str: { panel: 'embassy' } });
    await handleCommand({ ...deps, panelPublisher: publisher as never }, i.i);
    expect(i.last().content).toContain('Embassy panel');
    expect(i.last().content).not.toContain('Verification panel');
  });

  it('refuses a caller without Manage Server', async () => {
    const { deps } = await botSetup();
    const i = inv({ group: 'setup', sub: 'panel', admin: false, str: {} });
    await handleCommand(deps, i.i);
    expect(i.last().content).toContain('Manage Server');
  });
});

describe('/setup language and server identity', () => {
  it('switches the server language and answers in the new one', async () => {
    const { deps } = await botSetup();
    const i = inv({ group: 'setup', sub: 'language', admin: true, str: { language: 'ar' } });
    await handleCommand(deps, i.i);
    expect(i.last().content).toContain('السيرفر بيتكلم');
    expect((await getGuildConfig(deps.db, 'A'))!.language).toBe('ar');
  });

  it('saves the community type and the party / unit / alliance id', async () => {
    const { deps } = await botSetup();
    await handleCommand(deps, inv({ group: 'setup', sub: 'community', admin: true, str: { type: 'party' } }).i);
    expect((await getGuildConfig(deps.db, 'A'))!.communityType).toBe('party');

    const id = inv({ group: 'setup', sub: 'game-id', admin: true, str: { kind: 'party', id: 'pt_77' } });
    await handleCommand(deps, id.i);
    expect(id.last().content).toContain('plays for party');
    expect((await getGuildConfig(deps.db, 'A'))!.partyId).toBe('pt_77');
  });

  it('keeps the server identity for Manage Server only, even for a trusted bot administrator', async () => {
    const { deps } = await botSetup();
    const trusted = inv({ group: 'setup', sub: 'community', admin: false, roles: ['900000000000000123'], str: { type: 'alliance' } });
    await handleCommand(deps, trusted.i);
    expect(trusted.last().content).toContain('Manage Server');
    expect((await getGuildConfig(deps.db, 'A'))!.communityType).not.toBe('alliance');
  });
});

describe('/setup verification settings', () => {
  it('saves and clears the unverified role', async () => {
    const { deps } = await botSetup();
    const on = inv({ group: 'setup', sub: 'unverified-role', admin: true, role: { role: '700000000000000001' } });
    await handleCommand(deps, on.i);
    expect((await getGuildConfig(deps.db, 'A'))!.unverifiedRoleId).toBe('700000000000000001');
    const off = inv({ group: 'setup', sub: 'unverified-role', admin: true, str: { state: 'off' } });
    await handleCommand(deps, off.i);
    const cfg = (await getGuildConfig(deps.db, 'A'))!;
    expect(cfg.unverifiedRoleEnabled).toBe(false);
    expect(cfg.unverifiedRoleId).toBeNull();
  });

  it('saves the staff log channel and refuses the panel channel for it', async () => {
    const { deps } = await botSetup();
    await updateGuildSettings(deps.db, 'A', { verification_channel_id: '500000000000000001' }, null);
    const same = inv({ group: 'setup', sub: 'log-channel', admin: true, channel: { channel: '500000000000000001' } });
    await handleCommand(deps, same.i);
    expect(same.last().content).toContain('SAME_AS_PANEL');

    const ok = inv({ group: 'setup', sub: 'log-channel', admin: true, channel: { channel: '500000000000000002' } });
    await handleCommand(deps, ok.i);
    expect((await getGuildConfig(deps.db, 'A'))!.verificationLogChannelId).toBe('500000000000000002');
  });

  it('sets the auto-sync state and interval, and /setup status reports it', async () => {
    const { deps } = await botSetup();
    const i = inv({ group: 'setup', sub: 'sync', admin: true, str: { state: 'on', every: '6' } });
    await handleCommand(deps, i.i);
    const cfg = (await getGuildConfig(deps.db, 'A'))!;
    expect(cfg.autoSyncEnabled).toBe(true);
    expect(cfg.syncIntervalMinutes).toBe(360);
    const status = inv({ group: 'setup', sub: 'status', admin: true });
    await handleCommand(deps, status.i);
    expect(status.last().content).toContain('every 6 hours');
  });
});

describe('/setup admin-role and role mappings', () => {
  it('adds, lists and removes a bot-administrator role', async () => {
    const { deps } = await botSetup();
    const role = '900000000000000123';
    await handleCommand(deps, inv({ group: 'setup', sub: 'admin-role', admin: true, str: { action: 'add' }, role: { role } }).i);
    expect((await listAdminRoles(deps.db, 'A')).map((r) => r.roleId)).toEqual([role]);
    const list = inv({ group: 'setup', sub: 'admin-role', admin: true });
    await handleCommand(deps, list.i);
    expect(list.last().content).toContain(role);
    await handleCommand(deps, inv({ group: 'setup', sub: 'admin-role', admin: true, str: { action: 'remove' }, role: { role } }).i);
    expect(await listAdminRoles(deps.db, 'A')).toHaveLength(0);
  });

  it('lists mappings and removes one by kind', async () => {
    const { deps } = await botSetup();
    await addRoleMapping(deps.db, { guildId: 'A', kind: 'president', discordRoleId: '800000000000000011', actor: null });
    const list = inv({ group: 'setup', sub: 'roles', admin: true });
    await handleCommand(deps, list.i);
    expect(list.last().content).toContain('president');

    const unmap = inv({ group: 'setup', sub: 'unmap', admin: true, str: { office: 'president' } });
    await handleCommand(deps, unmap.i);
    expect(await listRoleMappings(deps.db, 'A')).toHaveLength(0);
  });
});

describe('/setup role-log and the settings refusals', () => {
  it('switches the role-change log on and off', async () => {
    const { deps } = await botSetup();
    const on = inv({ group: 'setup', sub: 'role-log', admin: true, channel: { channel: '500000000000000009' } });
    await handleCommand(deps, on.i);
    expect(await getRoleLog(deps.db, 'A')).toMatchObject({ enabled: true, channelId: '500000000000000009' });
    const off = inv({ group: 'setup', sub: 'role-log', admin: true, str: { state: 'off' } });
    await handleCommand(deps, off.i);
    expect((await getRoleLog(deps.db, 'A')).enabled).toBe(false);
  });

  it('refuses the staff log channel as the verification panel channel, in words, instead of failing the interaction', async () => {
    const { deps } = await botSetup();
    await handleCommand(deps, inv({ group: 'setup', sub: 'log-channel', admin: true, channel: { channel: '500000000000000010' } }).i);
    const clash = inv({ group: 'setup', sub: 'verification-channel', admin: true, channel: { channel: '500000000000000010' } });
    await handleCommand(deps, clash.i);
    expect(clash.last().content).toContain('CHANNEL_IS_LOG_CHANNEL');
    expect((await getGuildConfig(deps.db, 'A'))!.verificationChannelId).toBeNull();
  });
});

describe('/setup office refusals', () => {
  it('says why a position cannot be mapped here instead of showing a bare code', async () => {
    const { deps } = await botSetup();
    const dedicated = inv({ group: 'setup', sub: 'office', admin: true, str: { office: 'proxy_citizen' }, role: { role: '800000000000000021' } });
    await handleCommand(deps, dedicated.i);
    expect(dedicated.last().content).toContain('dashboard');

    const unknown = inv({ group: 'setup', sub: 'office', admin: true, str: { office: 'not_a_position' }, role: { role: '800000000000000022' } });
    await handleCommand(deps, unknown.i);
    expect(unknown.last().content).toContain('not a position this bot knows');
  });
});

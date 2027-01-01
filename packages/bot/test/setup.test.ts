import { describe, expect, it } from 'vitest';

import { getApprovalSettings } from '@aon/db';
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

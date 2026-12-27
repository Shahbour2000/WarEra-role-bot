import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MEMBER_WRITES, guardWrites, guardedWrite, syncOneUser } from '../src/index.js';
import { ROLE, link, map, rosterOf, setup } from './harness.js';

const move = `UPDATE account_links SET status='unlinked'`;

describe('the write gate: a link that moved or ended is never written', () => {
  it('an ending that lands in the middle of a sync stops every later write, and the role already added is on record', async () => {
    const h = await setup();
    await map(h.db, 'A', 'president', ROLE.pres); await map(h.db, 'A', 'president', ROLE.econ); await link(h.db, 'A', 'd1', 'p1'); h.discord.give('A', 'd1');
    h.game.roster = rosterOf('eg', [{ userId: 'p1', role: 'president' }]);
    const discord = guardWrites(h.db, h.discord, MEMBER_WRITES);
    let writes = 0;
    const racing = new Proxy(discord, { get(t, p) { const v = Reflect.get(t, p) as unknown; if (typeof v !== 'function') return v; return p === 'addRole' ? async (...a: unknown[]) => { await (v as (...x: unknown[]) => Promise<void>)(...a); if (++writes === 1) await h.db.query(move); } : (v as (...x: unknown[]) => unknown).bind(t); } });
    const r = await syncOneUser({ db: h.db, game: h.game, discord: racing }, 'A', 'd1');
    expect(r).toMatchObject({ outcome: 'skipped', note: 'link_ended' });
    expect(writes).toBe(1);
    expect((await h.db.query<{ n: number }>(`SELECT cardinality(managed_role_ids) AS n FROM account_links`)).rows).toEqual([{ n: 1 }]);
  });
  it('ending a link waits for the write in flight', async () => {
    const h = await setup(); await link(h.db, 'A', 'd1', 'p1');
    let finish!: () => void; const gate = new Promise<void>((r) => { finish = r; });
    const order: string[] = [];
    const write = guardedWrite(h.db, 'A', 'd1', async () => { await gate; order.push('write'); });
    await new Promise((r) => setTimeout(r, 100));
    const end = h.db.query(move).then(() => order.push('ended'));
    await new Promise((r) => setTimeout(r, 200)); finish();
    await Promise.all([write, end]);
    expect(order).toEqual(['write', 'ended']);
  });
  it('member writes exist in one adapter only, and the bot builds it wrapped', () => {
    const root = new URL('../../', import.meta.url);
    const files = ['bot', 'sync', 'web', 'db', 'warera-bot'].flatMap((p) => readdirSync(new URL(`${p}/src/`, root), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => `${p}/src/${f}`));
    const using = (re: RegExp) => files.filter((f) => re.test(readFileSync(new URL(f, root), 'utf8')));
    expect(using(/\.roles\.(add|remove|set)\(/)).toEqual(['bot/src/discord-gateway.ts']);
    expect(using(/new DiscordJsGateway\(/)).toEqual(['bot/src/run.ts']);
    expect(readFileSync(new URL('bot/src/run.ts', root), 'utf8')).toContain('guardWrites(db, new DiscordJsGateway(client), MEMBER_WRITES)');
  });
});

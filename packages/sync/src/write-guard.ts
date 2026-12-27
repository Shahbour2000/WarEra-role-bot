import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '@aon/db';

/**
 * The one gate for every write on a Discord member (roles, nickname, embassy channel access). The check and the write share one
 * transaction that row-locks the member's links, so moving or ending a link WAITS for a write in flight and every later write sees it.
 */
export class WriteRefused extends Error {
  constructor(readonly reason: 'link_ended') { super(reason); this.name = 'WriteRefused'; }
}
export interface WriteScope { /** A sync writes only while ITS link still belongs to this member. */ linkId?: string; /** An ambassador grant writes only while the member still holds the player's link. */ grantAuthorizationId?: string }
const scope = new AsyncLocalStorage<WriteScope>();
export const inWriteScope = <T>(s: WriteScope, fn: () => Promise<T>): Promise<T> => scope.run(s, fn);

/** Each guarded write holds a pool connection while Discord answers: never let them take the whole pool. */
const MAX_PARALLEL = 2;
let running = 0; const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  while (running >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

export function guardedWrite<T>(db: Db, guildId: string, userId: string, write: () => Promise<T>, addedRole?: string): Promise<T> {
  const s = scope.getStore() ?? {};
  return slot(() => db.tx(async (t) => {
    const links = (await t.query<{ id: string; status: string; player_id: string }>(
      `SELECT id, status, player_id FROM account_links WHERE guild_id=$1 AND discord_user_id=$2 FOR NO KEY UPDATE`, [guildId, userId])).rows
      .filter((l) => l.status === 'verified' || l.status === 'admin_linked');
    if (s.linkId && !links.some((l) => l.id === s.linkId)) throw new WriteRefused('link_ended');
    if (s.grantAuthorizationId) {
      const a = (await t.query<{ player_id: string }>(`SELECT player_id FROM embassy_authorizations WHERE id=$1`, [s.grantAuthorizationId])).rows[0];
      if (!links.some((l) => l.player_id === a?.player_id)) throw new WriteRefused('link_ended');
    }
    // Recorded in the SAME transaction as the write, so a move or an unlink right after it knows about this role. A failed write rolls it back.
    if (s.linkId && addedRole) await t.query(`UPDATE account_links SET managed_role_ids = array_append(managed_role_ids, $2) WHERE id=$1 AND NOT ($2 = ANY(managed_role_ids))`, [s.linkId, addedRole]);
    return write();
  }));
}

/** Wraps a gateway so that the named methods pass through the gate. `userArg` is the position of the Discord user id. */
export function guardWrites<G extends object>(db: Db, inner: G, userArg: Partial<Record<keyof G & string, number>>): G {
  return new Proxy(inner, {
    get(target, prop) {
      const v = Reflect.get(target, prop) as unknown;
      if (typeof v !== 'function') return v;
      const at = (userArg as Record<string | symbol, number | undefined>)[prop];
      const call = (...args: unknown[]) => (v as (...a: unknown[]) => Promise<unknown>).apply(target, args);
      return at === undefined ? (v as (...a: unknown[]) => unknown).bind(target) : (...args: unknown[]) => guardedWrite(db, args[0] as string, args[at] as string, () => call(...args), prop === 'addRole' ? args[2] as string : undefined);
    },
  });
}
export const MEMBER_WRITES = { addRole: 1, removeRole: 1, setNickname: 1 } as const;
export const CHANNEL_WRITES = { allowChannelAccess: 2, revokeChannelAccess: 2 } as const;

/** Posts each server's role changes to its chosen channel. A change is marked posted only after Discord accepted it; a failure is retried next round. */
import type { Client } from 'discord.js';
import { advanceRoleLog, getGuildConfig, getRoleLog, listRoleLogGuilds, pendingEmbassyEvents, pendingRoleChanges, type Db, type EmbassyEvent, type LogKind, type RoleChange } from '@aon/db';
import { COLORS, fitEmbed, rtl } from './embed-kit.js';
import { t, type Lang } from './messages.js';
import type { EmbedJson } from './profile-card.js';
import { postToLogChannel } from './verification-log-sink.js';

export type RoleLogPost = (a: { guildId: string; channelId: string; embed: EmbedJson; nonce: string }) => Promise<unknown>;

const line = (lang: Lang, c: RoleChange) =>
  `<@${c.userId}> ${[...c.added.map((r) => `+<@&${r}>`), ...c.removed.map((r) => `−<@&${r}>`)].join(' ')} · ${c.actorId ? `<@${c.actorId}>` : t(lang, 'rl_bot')}`;

const who = (lang: Lang, actorId: string | null) => (actorId ? `<@${actorId}>` : t(lang, 'rl_bot'));
const PERSON: readonly string[] = ['embassy.authorized', 'embassy.revoked', 'embassy.revocation_failed'];   // their target is a member; the others' is a record id
const embassyLine = (lang: Lang, e: EmbassyEvent) => {
  const d = e.details.after ?? e.details;
  const what = PERSON.includes(e.action) ? [`<@${e.target}>`] : [d.channelId ? `<#${d.channelId}>` : '', d.roleId ? `<@&${d.roleId}>` : ''];
  return [t(lang, `el_${e.action.slice('embassy.'.length)}` as 'el_registered'), ...what.filter(Boolean), '·', who(lang, e.actorId)].join(' ');
};

/** One embed per server per log per round: as many whole entries as fit. */
async function deliver<E extends { id: string }>(db: Db, post: RoleLogPost, now: Date, log: (m: string) => void, o: {
  kind: LogKind; title: 'rl_title' | 'el_title'; prefix: string; pending: (db: Db, guildId: string, a: { before: Date; limit: number }) => Promise<E[]>; line: (lang: Lang, e: E) => string;
}): Promise<void> {
  for (const guildId of await listRoleLogGuilds(db, o.kind)) {
    try {
      const { channelId } = await getRoleLog(db, guildId, o.kind); const cfg = await getGuildConfig(db, guildId);
      const entries = await o.pending(db, guildId, { before: new Date(now.getTime() - 10_000), limit: 15 });
      if (!channelId || !cfg || !entries.length) continue;
      const lines: string[] = []; let last = '';
      for (const e of entries) {
        const next = o.line(cfg.language, e).slice(0, 3000);
        if (lines.length && lines.join('\n').length + next.length > 3500) break;
        lines.push(next); last = e.id;
      }
      await post({ guildId, channelId, embed: fitEmbed({ title: t(cfg.language, o.title), description: rtl(cfg.language, lines.join('\n')), color: COLORS.info }), nonce: `${o.prefix}-${last}` });
      await advanceRoleLog(db, guildId, last, o.kind);
    } catch (e) { log(`${o.kind} log: guild=${guildId} ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); }   // one server's broken channel never stops the others
  }
}

export async function deliverRoleLogs(db: Db, post: RoleLogPost, now: Date, log: (m: string) => void = () => undefined): Promise<void> {
  await deliver(db, post, now, log, { kind: 'roles', title: 'rl_title', prefix: 'rl', pending: pendingRoleChanges, line });
  await deliver(db, post, now, log, { kind: 'embassies', title: 'el_title', prefix: 'el', pending: pendingEmbassyEvents, line: embassyLine });
}

export function startRoleLogWorker(db: Db, client: Client, log: (m: string) => void, intervalMs = 15_000): { stop(): void } {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    deliverRoleLogs(db, (a) => postToLogChannel(client, a), new Date(), log).catch((e) => log(`role log error: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`)).finally(() => { busy = false; });
  }, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}

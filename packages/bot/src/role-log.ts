/** Posts each server's role changes to its chosen channel. A change is marked posted only after Discord accepted it; a failure is retried next round. */
import type { Client } from 'discord.js';
import { advanceRoleLog, getGuildConfig, getRoleLog, listRoleLogGuilds, pendingRoleChanges, type Db, type RoleChange } from '@aon/db';
import { COLORS, fitEmbed, rtl } from './embed-kit.js';
import { t, type Lang } from './messages.js';
import type { EmbedJson } from './profile-card.js';
import { postToLogChannel } from './verification-log-sink.js';

export type RoleLogPost = (a: { guildId: string; channelId: string; embed: EmbedJson; nonce: string }) => Promise<unknown>;

const line = (lang: Lang, c: RoleChange) =>
  `<@${c.userId}> ${[...c.added.map((r) => `+<@&${r}>`), ...c.removed.map((r) => `−<@&${r}>`)].join(' ')} · ${c.actorId ? `<@${c.actorId}>` : t(lang, 'rl_bot')}`;

/** One embed per server per round: as many whole changes as fit. */
export async function deliverRoleLogs(db: Db, post: RoleLogPost, now: Date, log: (m: string) => void = () => undefined): Promise<void> {
  for (const guildId of await listRoleLogGuilds(db)) {
    try {
      const { channelId } = await getRoleLog(db, guildId); const cfg = await getGuildConfig(db, guildId);
      const changes = await pendingRoleChanges(db, guildId, { before: new Date(now.getTime() - 10_000), limit: 15 });
      if (!channelId || !cfg || !changes.length) continue;
      const lines: string[] = []; let last = '';
      for (const c of changes) {
        const next = line(cfg.language, c).slice(0, 3000);
        if (lines.length && lines.join('\n').length + next.length > 3500) break;
        lines.push(next); last = c.id;
      }
      await post({ guildId, channelId, embed: fitEmbed({ title: t(cfg.language, 'rl_title'), description: rtl(cfg.language, lines.join('\n')), color: COLORS.info }), nonce: `rl-${last}` });
      await advanceRoleLog(db, guildId, last);
    } catch (e) { log(`role log: guild=${guildId} ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); }   // one server's broken channel never stops the others
  }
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

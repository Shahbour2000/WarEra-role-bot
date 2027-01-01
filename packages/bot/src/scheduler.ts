import { claimDueGuilds, recoverStaleJobs, scheduleRetry, type Db } from '@aon/db';

/**
 * One scheduler pass. The schedule lives in the DATABASE (guilds.next_sync_at), not in this process:
 *  - `claimDueGuilds` atomically advances each due guild's next_sync_at, so two workers (or a restarted one) never run
 *    the same slot twice, and changing a guild's interval can never create a second recurring job;
 *  - the game API budget is shared by every guild, so ONE guild works at any moment; due guilds take TURNS (a group of members each),
 *    so a large server delays the others by a turn, not by its whole run;
 *  - a run that throws is retried soon instead of waiting a full interval.
 * The in-process timer below only decides WHEN to look; if it stops, the schedule is untouched in the database.
 */
export async function schedulerTick(db: Db, now: Date, run: ScheduledRun, log: (m: string) => void = () => undefined, rotation: Rotation = createRotation()): Promise<string[]> {
  const claimed = await claimDueGuilds(db, now);
  await Promise.all(claimed.map((g) => rotation.join(g, (yieldTurn) => run(g, yieldTurn)).catch(async (e: unknown) => {
    log(`scheduled sync failed for ${g}: ${e instanceof Error ? e.message : 'error'}`);
    await scheduleRetry(db, g, now).catch(() => undefined);
  })));
  return claimed;
}

/** `yieldTurn` hands the turn to the next waiting guild and resolves when this one is up again. */
export type ScheduledRun = (guildId: string, yieldTurn: () => Promise<void>) => Promise<unknown>;
export interface Rotation { join(guildId: string, work: (yieldTurn: () => Promise<void>) => Promise<unknown>): Promise<void> }
/** First come, first served, and back of the line after every turn. A guild already in the line is not added twice. */
export function createRotation(): Rotation {
  let tail: Promise<void> = Promise.resolve();
  const inLine = new Set<string>();
  const take = async (): Promise<() => void> => {
    const before = tail; let done!: () => void;
    tail = new Promise<void>((resolve) => { done = resolve; });
    await before;
    return done;
  };
  return {
    async join(guildId, work) {
      if (inLine.has(guildId)) return;
      inLine.add(guildId);
      let done = await take();
      try { await work(async () => { done(); done = await take(); }); } finally { done(); inLine.delete(guildId); }
    },
  };
}

export function startScheduler(db: Db, run: ScheduledRun, log: (m: string) => void, intervalMs = 60_000): { stop(): void } {
  const rotation = createRotation();   // shared by every tick: a guild that falls due during a long run joins the line at once
  const timer = setInterval(() => {
    schedulerTick(db, new Date(), run, log, rotation).catch((e) => log(`scheduler error: ${e instanceof Error ? e.message : 'error'}`));
  }, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
export { recoverStaleJobs };

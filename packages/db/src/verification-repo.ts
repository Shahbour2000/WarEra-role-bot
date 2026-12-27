import { randomUUID } from 'node:crypto';
import { generateVerificationCode, getVerificationProfile, hashVerificationCode, VERIFICATION } from '@aon/core';
import { audit } from './audit.js';
import type { Db } from './db.js';
import { ensureGuildLinkTx, isProof, type GlobalMethod, type GlobalUnlinkResult } from './global-links-repo.js';

export type AttemptStatus = 'pending' | 'verified' | 'expired' | 'cancelled' | 'locked' | 'superseded';
export interface Attempt { id: string; guildId: string; discordUserId: string; playerId: string; playerUsername: string | null; codeHash: string; status: AttemptStatus; createdAt: Date; expiresAt: Date; checkCount: number; lastCheckAt: Date | null; lastResult: string | null }
interface Row { id: string; guild_id: string; discord_user_id: string; player_id: string; player_username: string | null; code_hash: string; status: AttemptStatus; created_at: Date; expires_at: Date; check_count: number; last_check_at: Date | null; last_result: string | null }
const map = (r: Row): Attempt => ({ id: r.id, guildId: r.guild_id, discordUserId: r.discord_user_id, playerId: r.player_id, playerUsername: r.player_username, codeHash: r.code_hash, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at, checkCount: r.check_count, lastCheckAt: r.last_check_at, lastResult: r.last_result });
const REPLACE_CONFIRMED = 'verification.replace_confirmed';
/** The consent lives in the append-only audit trail, written in the same transaction as its attempt. */
export async function replaceWasConfirmed(db: Db, attempt: { id: string; guildId: string }): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM audit_events WHERE guild_id=$1 AND action=$2 AND details->>'attemptId'=$3 LIMIT 1`, [attempt.guildId, REPLACE_CONFIRMED, attempt.id])).rows.length > 0;
}
/**
 * A new proof of ownership MOVES the player's link to the prover, in every server. The proof wins a clash: the prover's own row in a
 * server is ended (audited first, never deleted) and its roles are carried onto the moved row, so the next sync settles them.
 * Returns the roles the old account held per server: the caller takes them off that account.
 */
async function moveLinkTx(t: Db, a: { from: { id: string; discord_user_id: string; player_id: string; method: GlobalMethod }; to: string; attemptId: string; guildId: string }): Promise<GlobalUnlinkResult> {
  const { from, to } = a;
  await t.query(`UPDATE global_links SET discord_user_id=$2, method='company_verified', attempt_id=$3, verified_at=now(), verified_in_guild=$4 WHERE id=$1`, [from.id, to, a.attemptId, a.guildId]);
  const rows = (await t.query<{ id: string; guild_id: string; status: string; managed_role_ids: string[] }>(
    `SELECT id, guild_id, status, managed_role_ids FROM account_links WHERE player_id=$1 AND discord_user_id=$2 AND status IN ('verified','admin_linked','pending') ORDER BY guild_id FOR UPDATE`, [from.player_id, from.discord_user_id])).rows;
  const guilds: GlobalUnlinkResult['guilds'] = [];
  for (const row of rows) {
    const details = { from: from.discord_user_id, to, attemptId: a.attemptId, reason: 'ownership_proof' };
    if (row.status === 'pending') {                       // an open claim by the old account: closed, not moved
      await t.query(`UPDATE account_links SET status='unlinked', reviewed_by=$2, reviewed_at=now() WHERE id=$1`, [row.id, to]);
      await audit(t, { guildId: row.guild_id, actor: to, action: 'link.displaced_by_verification', target: from.player_id, details });
      continue;
    }
    const losers = (await t.query<{ id: string; player_id: string; managed_role_ids: string[] }>(
      `SELECT id, player_id, managed_role_ids FROM account_links WHERE guild_id=$1 AND discord_user_id=$2 AND status IN ('verified','admin_linked','pending') FOR UPDATE`, [row.guild_id, to])).rows;
    for (const l of losers) {
      await audit(t, { guildId: row.guild_id, actor: to, action: 'link.displaced_by_verification', target: l.player_id, details: { ...details, merged: true, mergedDiscordUserId: to, mergedRoleIds: l.managed_role_ids } });
      await t.query(`UPDATE account_links SET status='unlinked', reviewed_by=$2, reviewed_at=now(), managed_role_ids='{}' WHERE id=$1`, [l.id, to]);
    }
    await audit(t, { guildId: row.guild_id, actor: to, action: 'link.displaced_by_verification', target: from.player_id, details: { ...details, moved: true } });
    await t.query(`UPDATE account_links SET discord_user_id=$2, status='verified', method='global_link', managed_role_ids=$3, reviewed_by=$2, reviewed_at=now() WHERE id=$1`,
      [row.id, to, [...new Set(losers.flatMap((l) => l.managed_role_ids))]]);
    guilds.push({ guildId: row.guild_id, managedRoleIds: row.managed_role_ids });
  }
  // The server where the proof happened always has the move on record, even when the old account had no link there.
  if (!rows.some((r) => r.guild_id === a.guildId)) await audit(t, { guildId: a.guildId, actor: to, action: 'link.displaced_by_verification', target: from.player_id, details: { from: from.discord_user_id, to, attemptId: a.attemptId, reason: 'ownership_proof' } });
  return { discordUserId: from.discord_user_id, playerId: from.player_id, method: from.method, guilds };
}
const isUnique = (e: unknown) => /unique|duplicate/i.test(e instanceof Error ? e.message : '');

export type CreateResult =
  | { ok: true; attemptId: string; code: string; expiresAt: Date }
  | { ok: false; code: 'ALREADY_LINKED_SELF' | 'USER_LINKED_OTHER' | 'PLAYER_LINKED_OTHER' | 'RATE_LIMITED'; existingPlayerId?: string };

/** Opens (or replaces) the member's verification attempt. The plaintext code exists only in the returned value: the database gets its hash. */
export async function createAttempt(db: Db, a: { guildId: string; discordUserId: string; playerId: string; username: string | null; /** The member answered "replace it" for an account proven by another Discord user. */ replace?: boolean; now?: Date; rand?: (max: number) => number }): Promise<CreateResult> {
  const now = a.now ?? new Date();
  try {
    return await db.tx(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`verify:${a.discordUserId}`]);      // one opener per member at a time
      const mine = (await t.query<{ player_id: string; method: GlobalMethod; verified_in_guild: string | null }>(`SELECT player_id, method, verified_in_guild FROM global_links WHERE status='active' AND discord_user_id=$1`, [a.discordUserId])).rows[0];
      // Same account, never proven, made by another server: this server lets the member prove it.
      const provable = !!mine && getVerificationProfile().isolatedServers && mine.player_id === a.playerId && !isProof(mine.method) && mine.verified_in_guild !== a.guildId;
      if (mine && !provable) return { ok: false, code: mine.player_id === a.playerId ? 'ALREADY_LINKED_SELF' : 'USER_LINKED_OTHER', existingPlayerId: mine.player_id } as const;
      const owner = (await t.query<{ method: GlobalMethod }>(`SELECT method FROM global_links WHERE status='active' AND player_id=$1`, [a.playerId])).rows[0];
      // A proven link is replaced only after the member asked for it AND then proves ownership with a company code.
      if (owner && isProof(owner.method) && !(a.replace && getVerificationProfile().replaceProvenLink)) return { ok: false, code: 'PLAYER_LINKED_OTHER' } as const;
      const since = new Date(now.getTime() - 24 * 3_600_000);
      const n = Number((await t.query<{ n: string }>('SELECT count(*)::text AS n FROM verification_attempts WHERE discord_user_id=$1 AND created_at > $2', [a.discordUserId, since])).rows[0]!.n);
      if (n >= VERIFICATION.maxAttemptsPerDay) return { ok: false, code: 'RATE_LIMITED' } as const;
      await t.query(`UPDATE verification_attempts SET status='superseded', closed_at=$2, close_reason='replaced by a new attempt' WHERE discord_user_id=$1 AND status='pending'`, [a.discordUserId, now]);
      const id = randomUUID(); const code = generateVerificationCode(a.rand); const expiresAt = new Date(now.getTime() + VERIFICATION.ttlMs);
      await t.query(`INSERT INTO verification_attempts (id, guild_id, discord_user_id, player_id, player_username, code_hash, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, a.guildId, a.discordUserId, a.playerId, a.username, hashVerificationCode(id, code), now, expiresAt]);
      await audit(t, { guildId: a.guildId, actor: a.discordUserId, action: 'verification.opened', target: a.playerId, details: { attemptId: id } });
      if (owner && a.replace) await audit(t, { guildId: a.guildId, actor: a.discordUserId, action: REPLACE_CONFIRMED, target: a.playerId, details: { attemptId: id } });
      return { ok: true, attemptId: id, code, expiresAt } as const;
    });
  } catch (e) { if (isUnique(e)) return { ok: false, code: 'RATE_LIMITED' }; throw e; }
}

export async function getAttempt(db: Db, id: string): Promise<Attempt | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await db.query<Row>('SELECT * FROM verification_attempts WHERE id=$1', [id]);
  return rows[0] ? map(rows[0]) : null;
}
export async function getPendingAttemptForUser(db: Db, discordUserId: string, now: Date = new Date()): Promise<Attempt | null> {
  const { rows } = await db.query<Row>(`SELECT * FROM verification_attempts WHERE discord_user_id=$1 AND status='pending' AND expires_at > $2`, [discordUserId, now]);
  return rows[0] ? map(rows[0]) : null;
}

export type CheckGate = { ok: true; attempt: Attempt } | { ok: false; code: 'NOT_FOUND' | 'NOT_PENDING' | 'EXPIRED' | 'LOCKED' | 'TOO_SOON'; retryAfterMs?: number };
/** Gate in front of every game-API check: owner only, still pending, not expired, within the check limit and the minimum interval. Counts the check. */
export async function beginCheck(db: Db, a: { attemptId: string; discordUserId: string; now?: Date }): Promise<CheckGate> {
  const now = a.now ?? new Date();
  if (!/^[0-9a-f-]{36}$/i.test(a.attemptId)) return { ok: false, code: 'NOT_FOUND' };
  return db.tx(async (t) => {
    const r = (await t.query<Row>('SELECT * FROM verification_attempts WHERE id=$1 AND discord_user_id=$2 FOR UPDATE', [a.attemptId, a.discordUserId])).rows[0];   // somebody else's id is simply "not found"
    if (!r) return { ok: false, code: 'NOT_FOUND' } as const;
    if (r.status !== 'pending') return { ok: false, code: 'NOT_PENDING' } as const;
    if (r.expires_at.getTime() <= now.getTime()) {
      await t.query(`UPDATE verification_attempts SET status='expired', closed_at=$2, close_reason='expired' WHERE id=$1`, [r.id, now]);
      await audit(t, { guildId: r.guild_id, actor: r.discord_user_id, action: 'verification.expired', target: r.player_id, details: { attemptId: r.id } });
      return { ok: false, code: 'EXPIRED' } as const;
    }
    if (r.check_count >= VERIFICATION.maxChecks) {
      await t.query(`UPDATE verification_attempts SET status='locked', closed_at=$2, close_reason='too many checks' WHERE id=$1`, [r.id, now]);
      await audit(t, { guildId: r.guild_id, actor: r.discord_user_id, action: 'verification.locked', target: r.player_id, details: { attemptId: r.id } });
      return { ok: false, code: 'LOCKED' } as const;
    }
    if (r.last_check_at && now.getTime() - r.last_check_at.getTime() < VERIFICATION.minCheckIntervalMs) return { ok: false, code: 'TOO_SOON', retryAfterMs: VERIFICATION.minCheckIntervalMs - (now.getTime() - r.last_check_at.getTime()) } as const;
    await t.query('UPDATE verification_attempts SET check_count=check_count+1, last_check_at=$2 WHERE id=$1', [r.id, now]);
    return { ok: true, attempt: map({ ...r, check_count: r.check_count + 1, last_check_at: now }) } as const;
  });
}
/** Records why a check did not verify; an API outage does not use up one of the member's checks. */
export async function endCheck(db: Db, attemptId: string, result: 'code_not_found' | 'api_down' | 'player_missing' | 'incomplete_data'): Promise<void> {
  await db.query(`UPDATE verification_attempts SET last_result=$2, check_count = CASE WHEN $2 IN ('api_down','incomplete_data') THEN GREATEST(check_count-1,0) ELSE check_count END WHERE id=$1 AND status='pending'`, [attemptId, result]);
}

export async function cancelAttempt(db: Db, a: { attemptId: string; discordUserId: string; now?: Date }): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(a.attemptId)) return false;
  return db.tx(async (t) => {
    const { rows } = await t.query<{ guild_id: string; player_id: string }>(`UPDATE verification_attempts SET status='cancelled', closed_at=$3, close_reason='closed by the member' WHERE id=$1 AND discord_user_id=$2 AND status='pending' RETURNING guild_id, player_id`, [a.attemptId, a.discordUserId, a.now ?? new Date()]);
    if (rows[0]) await audit(t, { guildId: rows[0].guild_id, actor: a.discordUserId, action: 'verification.cancelled', target: rows[0].player_id, details: { attemptId: a.attemptId } });
    return rows.length > 0;
  });
}

export type CompleteResult =
  /** `approvalRequired`: the identity was proven and recorded globally, but THIS server wants an administrator's approval before the member becomes a citizen (no server link, no roles yet). */
  | { ok: true; linkId: string; alreadyLinked: boolean; displaced: GlobalUnlinkResult | null; approvalRequired: boolean }
  | { ok: false; code: 'NOT_FOUND' | 'NOT_PENDING' | 'EXPIRED' | 'USER_LINKED_OTHER' | 'PLAYER_LINKED_OTHER' | 'COMPANY_ALREADY_USED' };
/**
 * Called ONLY after the game API showed the attempt's code in a company of the attempt's player. One transaction: locks the attempt, the
 * global rows of both identities, creates the global link and this server's link, closes the attempt. Concurrent attempts for the same
 * Discord user or game account can never both succeed (partial unique indexes decide; the loser gets a clean refusal).
 */
export async function completeVerification(db: Db, a: { attemptId: string; discordUserId: string; companyId: string | null; now?: Date }): Promise<CompleteResult> {
  const now = a.now ?? new Date();
  try {
    return await db.tx(async (t): Promise<CompleteResult> => {
      const at = (await t.query<Row>('SELECT * FROM verification_attempts WHERE id=$1 AND discord_user_id=$2 FOR UPDATE', [a.attemptId, a.discordUserId])).rows[0];
      if (!at) return { ok: false, code: 'NOT_FOUND' };
      if (at.status !== 'pending') return { ok: false, code: 'NOT_PENDING' };
      if (at.expires_at.getTime() <= now.getTime()) return { ok: false, code: 'EXPIRED' };
      const globals = (await t.query<{ id: string; discord_user_id: string; player_id: string; method: GlobalMethod }>(
        `SELECT id, discord_user_id, player_id, method FROM global_links WHERE status='active' AND (discord_user_id=$1 OR player_id=$2) FOR UPDATE`, [at.discord_user_id, at.player_id])).rows;
      const exact = globals.find((g) => g.discord_user_id === at.discord_user_id && g.player_id === at.player_id);
      let displaced: GlobalUnlinkResult | null = null;
      if (exact && !isProof(exact.method) && getVerificationProfile().isolatedServers) await t.query(`UPDATE global_links SET method='company_verified', attempt_id=$2, verified_at=now() WHERE id=$1`, [exact.id, at.id]);
      if (!exact) {
        if (globals.some((g) => g.discord_user_id === at.discord_user_id)) return { ok: false, code: 'USER_LINKED_OTHER' };
        // Duplicate-company proof guard (WarEra): one company cannot back the proven link of ONE player and, at the same time, a NEW proof for ANOTHER
        // player. (Attempt-bound random codes already stop code reuse; this stops a company that was handed over / shared from minting a second identity
        // while the first proven link is still active. The first link must be unlinked before the company can prove somebody else.)
        if (a.companyId !== null && getVerificationProfile().companyReuseGuard) {
          const used = (await t.query<{ player_id: string }>(
            `SELECT v.player_id FROM verification_attempts v JOIN global_links g ON g.attempt_id = v.id AND g.status='active' AND g.method='company_verified'
              WHERE v.company_id = $1 AND v.status = 'verified' AND v.player_id <> $2 LIMIT 1`, [a.companyId, at.player_id])).rows[0];
          if (used) {
            await audit(t, { guildId: at.guild_id, actor: at.discord_user_id, action: 'verification.company_reuse_blocked', target: at.player_id, details: { attemptId: at.id, companyId: a.companyId, provenPlayerId: used.player_id } });
            return { ok: false, code: 'COMPANY_ALREADY_USED' };
          }
        }
        const other = globals.find((g) => g.player_id === at.player_id);
        if (other) {
          if (isProof(other.method) && !(await replaceWasConfirmed(t, { id: at.id, guildId: at.guild_id }))) return { ok: false, code: 'PLAYER_LINKED_OTHER' };
          displaced = await moveLinkTx(t, { from: other, to: at.discord_user_id, attemptId: at.id, guildId: at.guild_id });
        }
        if (!other) await t.query(`INSERT INTO global_links (discord_user_id, player_id, player_username, method, verified_in_guild, attempt_id) VALUES ($1,$2,$3,'company_verified',$4,$5)`, [at.discord_user_id, at.player_id, at.player_username, at.guild_id, at.id]);
      }
      const g = await ensureGuildLinkTx(t, { guildId: at.guild_id, discordUserId: at.discord_user_id });
      await t.query(`UPDATE verification_attempts SET status='verified', closed_at=$2, close_reason='verified', last_result='verified', company_id=$3, displaced_legacy=$4 WHERE id=$1`, [at.id, now, a.companyId, displaced !== null]);
      await audit(t, { guildId: at.guild_id, actor: at.discord_user_id, action: 'verification.verified', target: at.player_id, details: { attemptId: at.id, companyId: a.companyId, alreadyLinked: !!exact, displacedUser: displaced?.discordUserId ?? null } });
      return { ok: true, linkId: g.status === 'created' || g.status === 'exists' ? g.linkId : '', alreadyLinked: !!exact, displaced, approvalRequired: g.status === 'approval_required' };
    });
  } catch (e) {
    if (!isUnique(e)) throw e;
    return { ok: false, code: 'PLAYER_LINKED_OTHER' };       // a concurrent verification took the account first
  }
}

export interface VerificationStats { last30d: Record<AttemptStatus, number>; linkedMembers: { total: number; byMethod: Record<string, number> }; recent: { id: string; discordUserId: string; playerId: string; playerUsername: string | null; status: AttemptStatus; createdAt: Date; checkCount: number; lastResult: string | null }[] }
export async function verificationStats(db: Db, guildId: string, now: Date = new Date()): Promise<VerificationStats> {
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const st = await db.query<{ status: AttemptStatus; n: string }>('SELECT status, count(*)::text AS n FROM verification_attempts WHERE guild_id=$1 AND created_at > $2 GROUP BY status', [guildId, since]);
  const last30d: Record<AttemptStatus, number> = { pending: 0, verified: 0, expired: 0, cancelled: 0, locked: 0, superseded: 0 };
  for (const r of st.rows) last30d[r.status] = Number(r.n);
  const lm = await db.query<{ method: string; n: string }>(`SELECT g.method, count(*)::text AS n FROM account_links a JOIN global_links g ON g.status='active' AND g.discord_user_id=a.discord_user_id AND g.player_id=a.player_id WHERE a.guild_id=$1 AND a.status IN ('verified','admin_linked') GROUP BY g.method`, [guildId]);
  const byMethod: Record<string, number> = {}; let total = 0;
  for (const r of lm.rows) { byMethod[r.method] = Number(r.n); total += Number(r.n); }
  const rec = await db.query<Row>('SELECT * FROM verification_attempts WHERE guild_id=$1 ORDER BY created_at DESC LIMIT 20', [guildId]);
  return { last30d, linkedMembers: { total, byMethod }, recent: rec.rows.map((r) => ({ id: r.id, discordUserId: r.discord_user_id, playerId: r.player_id, playerUsername: r.player_username, status: r.status, createdAt: r.created_at, checkCount: r.check_count, lastResult: r.last_result })) };
}

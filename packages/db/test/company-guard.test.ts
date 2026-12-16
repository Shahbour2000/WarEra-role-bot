import { afterEach, describe, expect, it } from 'vitest';
import { AON_VERIFICATION, WARERA_VERIFICATION, setVerificationProfile } from '@aon/core';
import { beginCheck, completeVerification, createAttempt, unlinkGlobalSelf, type Db } from '../src/index.js';
import { addGuild, freshDb } from './helpers.js';

const G1 = '100000000000000001';
const U1 = '200000000000000001', U2 = '200000000000000002';
const P1 = '6a5c1e58e6be3b582b0baf3e', P2 = '6a5c1e58e6be3b582b0baf3f';
const COMPANY = '6a681e1da0e39dcd5116cdeb';
const T0 = new Date('2026-12-05T10:00:00Z'); const at = (ms: number) => new Date(T0.getTime() + ms);
const actions = async (db: Db) => (await db.query<{ action: string }>('SELECT action FROM audit_events WHERE guild_id=$1 ORDER BY id', [G1])).rows.map((r) => r.action);

async function attempt(db: Db, user: string, player: string, now: Date) {
  const r = await createAttempt(db, { guildId: G1, discordUserId: user, playerId: player, username: `n-${player}`, now }); if (!r.ok) throw new Error(r.code);
  const g = await beginCheck(db, { attemptId: r.attemptId, discordUserId: user, now }); if (!g.ok) throw new Error(g.code);
  return r.attemptId;
}

afterEach(() => setVerificationProfile(AON_VERIFICATION));

describe('duplicate-company proof guard (WarEra)', () => {
  setVerificationProfile(WARERA_VERIFICATION);   // vitest runs the callback synchronously at collection; each test re-applies it below

  it('a company that already backs player A\'s active proven link cannot prove player B', async () => {
    setVerificationProfile(WARERA_VERIFICATION); const db = await freshDb(); await addGuild(db, G1);
    const a = await attempt(db, U1, P1, at(0)); expect(await completeVerification(db, { attemptId: a, discordUserId: U1, companyId: COMPANY, now: at(1000) })).toMatchObject({ ok: true });
    const b = await attempt(db, U2, P2, at(2000));
    expect(await completeVerification(db, { attemptId: b, discordUserId: U2, companyId: COMPANY, now: at(3000) })).toEqual({ ok: false, code: 'COMPANY_ALREADY_USED' });
    expect((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM global_links WHERE status='active'`)).rows[0]!.n).toBe('1');   // no second identity was created
    expect((await db.query<{ status: string }>('SELECT status FROM verification_attempts WHERE id=$1', [b])).rows[0]!.status).toBe('pending');   // the attempt stays usable with another company
    expect(await actions(db)).toContain('verification.company_reuse_blocked');
  });
  it('the blocked attempt can still verify with a DIFFERENT company', async () => {
    setVerificationProfile(WARERA_VERIFICATION); const db = await freshDb(); await addGuild(db, G1);
    const a = await attempt(db, U1, P1, at(0)); await completeVerification(db, { attemptId: a, discordUserId: U1, companyId: COMPANY, now: at(1000) });
    const b = await attempt(db, U2, P2, at(2000)); await completeVerification(db, { attemptId: b, discordUserId: U2, companyId: COMPANY, now: at(3000) });
    expect(await completeVerification(db, { attemptId: b, discordUserId: U2, companyId: '6a681e1da0e39dcd5116cdec', now: at(4000) })).toMatchObject({ ok: true });
  });
  it('once the first link is removed, the company is free to prove somebody else (e.g. after a real sale)', async () => {
    setVerificationProfile(WARERA_VERIFICATION); const db = await freshDb(); await addGuild(db, G1);
    const a = await attempt(db, U1, P1, at(0)); await completeVerification(db, { attemptId: a, discordUserId: U1, companyId: COMPANY, now: at(1000) });
    await unlinkGlobalSelf(db, { discordUserId: U1, guildId: G1 });
    const b = await attempt(db, U2, P2, at(2000));
    expect(await completeVerification(db, { attemptId: b, discordUserId: U2, companyId: COMPANY, now: at(3000) })).toMatchObject({ ok: true });
  });
  it('different companies are never blocked by the guard', async () => {
    setVerificationProfile(WARERA_VERIFICATION); const db = await freshDb(); await addGuild(db, G1);
    const a = await attempt(db, U1, P1, at(0)); await completeVerification(db, { attemptId: a, discordUserId: U1, companyId: COMPANY, now: at(1000) });
    const b = await attempt(db, U2, P2, at(2000));
    expect(await completeVerification(db, { attemptId: b, discordUserId: U2, companyId: '6a681e1da0e39dcd5116ce00', now: at(3000) })).toMatchObject({ ok: true });
  });
  it('a null company id (not produced by WarEra) never triggers the guard', async () => {
    setVerificationProfile(WARERA_VERIFICATION); const db = await freshDb(); await addGuild(db, G1);
    const a = await attempt(db, U1, P1, at(0)); expect(await completeVerification(db, { attemptId: a, discordUserId: U1, companyId: null, now: at(1000) })).toMatchObject({ ok: true });
  });
});

describe('duplicate-company proof guard is OFF for Age of Nations (original behaviour preserved)', () => {
  it('the AoN profile lets a second player prove with the same company', async () => {
    setVerificationProfile(AON_VERIFICATION);
    const db = await freshDb(); await addGuild(db, G1);
    const a = await attempt(db, U1, P1, at(0)); expect(await completeVerification(db, { attemptId: a, discordUserId: U1, companyId: COMPANY, now: at(1000) })).toMatchObject({ ok: true });
    const b = await attempt(db, U2, P2, at(2000));
    expect(await completeVerification(db, { attemptId: b, discordUserId: U2, companyId: COMPANY, now: at(3000) })).not.toEqual({ ok: false, code: 'COMPANY_ALREADY_USED' });
    expect(await actions(db)).not.toContain('verification.company_reuse_blocked');
  });
});

import { describe, expect, it } from 'vitest';
import { WARERA_VERIFICATION, setVerificationProfile } from '@aon/core';
import { beginCheck, completeVerification, createAttempt, ensureGuildLink, forceLink, getGlobalLinkForPlayer } from '../src/index.js';
import { addGuild, freshDb } from './helpers.js';
setVerificationProfile(WARERA_VERIFICATION);

const A = '100000000000000001', B = '100000000000000002';
const U1 = '200000000000000001', U2 = '200000000000000002', ADMIN = '900000000000000001';
const setup = async () => { const db = await freshDb(); await addGuild(db, A); await addGuild(db, B); return db; };
const force = (db: Awaited<ReturnType<typeof setup>>, guildId: string, discordUserId: string, replace = false) =>
  forceLink(db, { guildId, adminId: ADMIN, discordUserId, playerId: 'P1', username: 'x', replace });

describe('server isolation: an administrator of one server never changes another', () => {
  it('a forced link does not activate in another server, and proving it there upgrades it', async () => {
    const db = await setup();
    expect(await force(db, A, U1)).toMatchObject({ ok: true });
    expect(await ensureGuildLink(db, { guildId: B, discordUserId: U1 })).toEqual({ status: 'no_global_link' });
    const t = await createAttempt(db, { guildId: B, discordUserId: U1, playerId: 'P1', username: 'x' });
    if (!t.ok) throw new Error(t.code);
    await beginCheck(db, { attemptId: t.attemptId, discordUserId: U1 });
    expect(await completeVerification(db, { attemptId: t.attemptId, discordUserId: U1, companyId: 'c' })).toMatchObject({ ok: true });
    expect((await getGlobalLinkForPlayer(db, 'P1'))?.method).toBe('company_verified');
  });
  it('force link with replace cannot end a link another server made', async () => {
    const db = await setup();
    await force(db, A, U1);
    expect(await force(db, B, U2, true)).toEqual({ ok: false, code: 'GLOBAL_CONFLICT' });
    expect((await getGlobalLinkForPlayer(db, 'P1'))?.discordUserId).toBe(U1);
    expect(await force(db, A, U2, true)).toMatchObject({ ok: true });            // its own server still can
  });
});

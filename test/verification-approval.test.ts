import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { createApprovalRequest, decideApprovalRequest, getApprovalSettings, setApprovalSettings } from '../src/db/approval-requests.js';
import { WarEraCompanyVerifier } from '../src/api/company-verification.js';
import { WarEraClient } from '../src/api/client.js';
import { SharedRateLimiter } from '../src/api/rate-limiter.js';
import { generateAccountVerificationCode, hashVerificationCode } from '../src/domain/account-linking.js';
import { normalizePlayer } from '../src/domain/player-profile.js';
import { normalizeGovernment } from '../src/domain/organizations.js';
import { evaluateEmbassyEligibility } from '../src/domain/embassy.js';

async function database() {
  const db = new PGlite();
  for (const name of ['0001_m1_foundation.sql','0002_player_profiles.sql','0003_organization_snapshots.sql','0004_global_verification.sql','0005_requests_and_embassies.sql']) {
    await db.exec(await readFile(new URL(`../src/db/migrations/${name}`, import.meta.url), 'utf8'));
  }
  await db.query("INSERT INTO warera_guilds(guild_id,locale) VALUES('guild-a','en'),('guild-b','ar')");
  return db;
}

describe('global verification foundation and generic approval engine', () => {
  it('migrates independent global attempts, approval queue/outbox and per-guild embassy mappings', async () => {
    const db = await database();
    const result = await db.query<{table_name:string}>("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
    expect(result.rows.map(x=>x.table_name)).toEqual(expect.arrayContaining(['warera_verification_attempts','warera_approval_settings','warera_approval_requests','warera_approval_outbox','warera_embassy_mappings']));
    await db.close();
  });

  it('keeps approval settings isolated by guild, deduplicates pending applications and records decisions', async () => {
    const db = await database();
    await setApprovalSettings(db as never,{guildId:'guild-a',actorId:'admin',enabled:true,reviewChannelId:'review-a',notificationTemplate:'Review {player}',reviewerRoleIds:['role-a'],trustedBotAdminRoleIds:[]});
    expect(await getApprovalSettings(db as never,'guild-b')).toMatchObject({enabled:false,reviewChannelId:null});
    expect(await getApprovalSettings(db as never,'guild-a')).toMatchObject({enabled:true,reviewChannelId:'review-a'});
    const input={guildId:'guild-a',requestType:'embassy_application',discordUserId:'user-a',playerId:'player-a',playerUsername:'Player',countryId:'country-a'};
    const first=await createApprovalRequest(db as never,input); const again=await createApprovalRequest(db as never,input);
    expect(first.created).toBe(true); expect(first.request.status).toBe('pending'); expect(again.created).toBe(false); expect(again.request.id).toBe(first.request.id);
    expect(await decideApprovalRequest(db as never,{guildId:'guild-a',requestId:first.request.id,reviewerId:'reviewer',approve:true})).toMatchObject({ok:false,reason:'embassy_revalidation_required'});
    expect((await decideApprovalRequest(db as never,{guildId:'guild-a',requestId:first.request.id,reviewerId:'reviewer',approve:true,freshEmbassyEligibility:true})).ok).toBe(true);
    const outbox=await db.query<{event_type:string}>("SELECT event_type FROM warera_approval_outbox WHERE request_id=$1",[first.request.id]);
    expect(outbox.rows.map(r=>r.event_type)).toContain('apply_approved_request');
    const audits=await db.query<{event_type:string}>('SELECT event_type FROM warera_audit_events');
    expect(audits.rows.map(r=>r.event_type)).toContain('approval_request_approved');
    await db.close();
  });

  it('auto-approves independently when the guild setting is disabled and persists durable events', async () => {
    const db=await database();
    const result=await createApprovalRequest(db as never,{guildId:'guild-a',requestType:'citizenship_verification',discordUserId:'user-b',playerId:'player-b',playerUsername:null});
    expect(result).toMatchObject({created:true,autoApproved:true,request:{status:'approved'}});
    expect((await db.query<{state:string}>("SELECT state FROM warera_guild_memberships WHERE guild_id='guild-a' AND discord_user_id='user-b'")).rows[0]?.state).toBe('approved');
    expect((await db.query('SELECT id FROM warera_approval_outbox WHERE request_id=$1',[result.request.id])).rows).toHaveLength(2);
    await db.close();
  });
});

describe('company proof safety gate', () => {
  it('keeps verification disabled by default and never treats a listed-but-unpaged mismatch as a negative', async () => {
    let calls=0;
    const client=new WarEraClient({}, {limiter:new SharedRateLimiter({limit:1000}),fetcher:async()=>{calls++;return Response.json({result:{data:{items:['company-1']}}});}});
    const verifier=new WarEraCompanyVerifier(client);
    expect(await verifier.verifyOwnedCompanyCode('player','attempt','hash')).toMatchObject({status:'unknown',reason:'company_ownership_semantics_not_confirmed'});
    expect(calls).toBe(0);
    const enabled=new WarEraCompanyVerifier(client,true);
    expect(await enabled.verifyOwnedCompanyCode('player','attempt','hash')).toMatchObject({status:'unknown',reason:'company_list_termination_unproven'});
  });

  it('binds random proof codes to the attempt and does not persist plaintext', () => {
    const code=generateAccountVerificationCode(()=>0);
    expect(code).toMatch(/^WERA-/); expect(hashVerificationCode('attempt-a',code)).not.toBe(hashVerificationCode('attempt-b',code));
  });
});

describe('Embassy eligibility uses only official current fields',()=>{
  it('accepts only direct IDs or the exact foreign affairs machine title, never custom titles or rights',()=>{
    const player=normalizePlayer({_id:'player-1',username:'Test',country:'country-1'});
    const gov=normalizeGovernment({_id:'government-1',country:'country-1',president:'other',vicePresident:'other-2',ministers:[
      {user:'player-1',title:'advisor',customTitle:'Foreign Affairs Minister',rights:['manageStateArmyMembers']},
      {user:'player-1',title:'minOfForeignAffairs',customTitle:'Anything',rights:[]},
    ]},undefined,'country-1')!;
    expect(evaluateEmbassyEligibility(player,gov)).toMatchObject({evidence:'qualifies',countryId:'country-1',positions:['foreign_affairs_minister']});
    const misleading=normalizeGovernment({_id:'government-2',country:'country-1',president:'other',vicePresident:'other-2',ministers:[{user:'player-1',title:'advisor',customTitle:'Foreign Affairs Minister',rights:['postAnnouncement']}]},undefined,'country-1')!;
    expect(evaluateEmbassyEligibility(player,misleading).evidence).toBe('not_qualifies');
    const incomplete=normalizeGovernment({_id:'government-3',country:'country-1',president:null,vicePresident:'other-2'},undefined,'country-1')!;
    expect(evaluateEmbassyEligibility(player,incomplete).evidence).toBe('unknown');
  });
});

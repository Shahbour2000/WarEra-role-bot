import { randomUUID } from 'node:crypto';
import { ACCOUNT_VERIFICATION, generateAccountVerificationCode, hashVerificationCode, newVerificationAttemptId } from '../domain/account-linking.js';
import { requestCitizenshipMembershipTx } from './approval-requests.js';
import { inTransaction, TransactionClient, TransactionDatabase } from './transactions.js';

export interface VerificationAttempt { id:string; originGuildId:string; discordUserId:string; playerId:string; playerUsername:string|null; codeHash:string; status:string; createdAt:Date; expiresAt:Date; checkCount:number; lastCheckAt:Date|null; lastResult:string|null }
interface AttemptRow { id:string; origin_guild_id:string; discord_user_id:string; warera_player_id:string; player_username:string|null; code_hash:string; status:string; created_at:Date; expires_at:Date; check_count:number; last_check_at:Date|null; last_result:string|null; check_lease_token?:string|null; check_lease_expires_at?:Date|null }
const mapAttempt=(r:AttemptRow):VerificationAttempt=>({id:r.id,originGuildId:r.origin_guild_id,discordUserId:r.discord_user_id,playerId:r.warera_player_id,playerUsername:r.player_username,codeHash:r.code_hash,status:r.status,createdAt:r.created_at,expiresAt:r.expires_at,checkCount:r.check_count,lastCheckAt:r.last_check_at,lastResult:r.last_result});
export type StartAttemptResult={status:'created';attempt:VerificationAttempt;code:string}|{status:'already_linked';playerId:string}|{status:'identity_conflict'}|{status:'rate_limited'}|{status:'attempt_conflict'};
const isUnique=(error:unknown)=>typeof error==='object'&&error!==null&&'code'in error&&(error as {code?:string}).code==='23505';

export async function startVerificationAttempt(db:TransactionDatabase,input:{guildId:string;discordUserId:string;playerId:string;playerUsername:string|null;now?:Date;random?: (max:number)=>number}):Promise<StartAttemptResult>{
 const now=input.now??new Date(); const id=newVerificationAttemptId(); const code=generateAccountVerificationCode(input.random);
 try{return await inTransaction(db,async tx=>{
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`warera-verify-user:${input.discordUserId}`]);
  const global=(await tx.query<{warera_player_id:string;method:string}>('SELECT warera_player_id,method FROM warera_global_links WHERE unlinked_at IS NULL AND discord_user_id=$1',[input.discordUserId])).rows[0];
  if(global?.method==='company_verified'&&global.warera_player_id!==input.playerId)return {status:'identity_conflict'};
  if(global?.method==='company_verified')return {status:'already_linked',playerId:global.warera_player_id};
  const since=new Date(now.getTime()-24*60*60_000);
  const count=Number((await tx.query<{count:string}>('SELECT count(*)::text AS count FROM warera_verification_attempts WHERE discord_user_id=$1 AND created_at>$2',[input.discordUserId,since])).rows[0]?.count??0);
  if(count>=ACCOUNT_VERIFICATION.maxAttemptsPerDay)return {status:'rate_limited'};
  await tx.query(`UPDATE warera_verification_attempts SET status='superseded',closed_at=$2,last_result='replaced_by_new_attempt',check_lease_token=NULL,check_lease_expires_at=NULL WHERE discord_user_id=$1 AND status='pending'`,[input.discordUserId,now]);
  const attempt=(await tx.query<AttemptRow>(`INSERT INTO warera_verification_attempts(id,origin_guild_id,discord_user_id,warera_player_id,player_username,code_hash,created_at,expires_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[id,input.guildId,input.discordUserId,input.playerId,input.playerUsername,hashVerificationCode(id,code),now,new Date(now.getTime()+ACCOUNT_VERIFICATION.ttlMs)])).rows[0]!;
  await tx.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'verification_attempt_opened',$3)`,[input.guildId,input.discordUserId,{attemptId:id,playerId:input.playerId}]);
  return {status:'created',attempt:mapAttempt(attempt),code};
 });}catch(error){if(isUnique(error))return {status:'attempt_conflict'};throw error;}
}

export async function getPendingVerificationAttempt(db:TransactionDatabase,discordUserId:string):Promise<VerificationAttempt|null>{
 const row=(await db.query<AttemptRow>(`SELECT * FROM warera_verification_attempts WHERE discord_user_id=$1 AND status='pending'`,[discordUserId])).rows[0];return row?mapAttempt(row):null;
}
export async function getVerificationAttempt(db:TransactionDatabase,id:string):Promise<VerificationAttempt|null>{
 if(!/^[0-9a-f-]{36}$/i.test(id))return null;const row=(await db.query<AttemptRow>('SELECT * FROM warera_verification_attempts WHERE id=$1',[id])).rows[0];return row?mapAttempt(row):null;
}
export type BeginCheckResult={ok:true;attempt:VerificationAttempt;leaseToken:string}|{ok:false;reason:'not_found'|'expired'|'too_soon'|'already_checking'|'locked'};
export async function beginVerificationCheck(db:TransactionDatabase,input:{attemptId:string;discordUserId:string;now?:Date}):Promise<BeginCheckResult>{
 const now=input.now??new Date();return inTransaction(db,async tx=>{
  const row=(await tx.query<AttemptRow>(`SELECT * FROM warera_verification_attempts WHERE id=$1 AND discord_user_id=$2 FOR UPDATE`,[input.attemptId,input.discordUserId])).rows[0];
  if(!row)return {ok:false,reason:'not_found'};
  if(row.status!=='pending')return {ok:false,reason:row.status==='locked'?'locked':'not_found'};
  if(row.expires_at<=now){await tx.query(`UPDATE warera_verification_attempts SET status='expired',closed_at=$2,last_result='expired' WHERE id=$1`,[row.id,now]);await audit(tx,row.origin_guild_id,input.discordUserId,'verification_attempt_expired',{attemptId:row.id});return {ok:false,reason:'expired'};}
  if(row.check_count>=ACCOUNT_VERIFICATION.maxChecks){await tx.query(`UPDATE warera_verification_attempts SET status='locked',closed_at=$2,last_result='max_checks' WHERE id=$1`,[row.id,now]);await audit(tx,row.origin_guild_id,input.discordUserId,'verification_attempt_locked',{attemptId:row.id});return {ok:false,reason:'locked'};}
  if(row.last_check_at&&now.getTime()-row.last_check_at.getTime()<ACCOUNT_VERIFICATION.minCheckIntervalMs)return {ok:false,reason:'too_soon'};
  if(row.check_lease_token&&row.check_lease_expires_at&&row.check_lease_expires_at>now)return {ok:false,reason:'already_checking'};
  const lease=randomUUID();const updated=(await tx.query<AttemptRow>(`UPDATE warera_verification_attempts SET last_check_at=$2,check_lease_token=$3,check_lease_expires_at=$4 WHERE id=$1 RETURNING *`,[row.id,now,lease,new Date(now.getTime()+120_000)])).rows[0]!;
  return {ok:true,attempt:mapAttempt(updated),leaseToken:lease};
 });
}
export async function finishVerificationCheck(db:TransactionDatabase,input:{attemptId:string;discordUserId:string;leaseToken:string;result:string;consumeCheck:boolean;now?:Date}):Promise<void>{
 const now=input.now??new Date();await inTransaction(db,async tx=>{
  const row=(await tx.query<AttemptRow>(`SELECT * FROM warera_verification_attempts WHERE id=$1 AND discord_user_id=$2 AND check_lease_token=$3 AND status='pending' FOR UPDATE`,[input.attemptId,input.discordUserId,input.leaseToken])).rows[0];if(!row)return;
  const count=row.check_count+(input.consumeCheck?1:0);const status=count>=ACCOUNT_VERIFICATION.maxChecks?'locked':'pending';
  await tx.query(`UPDATE warera_verification_attempts SET check_count=$2,status=$3,closed_at=CASE WHEN $3='locked' THEN $4 ELSE NULL END,check_lease_token=NULL,check_lease_expires_at=NULL,last_result=$5 WHERE id=$1`,[row.id,count,status,now,input.result]);
  if(input.consumeCheck)await audit(tx,row.origin_guild_id,input.discordUserId,status==='locked'?'verification_attempt_locked':'verification_code_checked',{attemptId:row.id,result:input.result,checks:count});
 });
}

export type CompleteVerificationResult={status:'linked'|'already_linked';playerId:string;guildMembershipState:'pending'|'approved'}|{status:'identity_conflict'}|{status:'attempt_invalid'};
export async function completeAccountVerification(db:TransactionDatabase,input:{attemptId:string;discordUserId:string;leaseToken:string;companyId:string;now?:Date}):Promise<CompleteVerificationResult>{
 const now=input.now??new Date();return inTransaction(db,async tx=>{
  const row=(await tx.query<AttemptRow>(`SELECT * FROM warera_verification_attempts WHERE id=$1 AND discord_user_id=$2 AND check_lease_token=$3 AND status='pending' FOR UPDATE`,[input.attemptId,input.discordUserId,input.leaseToken])).rows[0];
  if(!row||row.expires_at<=now)return {status:'attempt_invalid'};
  const lockKeys=[`warera-global-discord:${row.discord_user_id}`,`warera-global-player:${row.warera_player_id}`].sort();
  for(const key of lockKeys)await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[key]);
  const conflicts=(await tx.query<{id:string;discord_user_id:string;warera_player_id:string;method:string}>(`SELECT id,discord_user_id,warera_player_id,method FROM warera_global_links WHERE unlinked_at IS NULL AND (discord_user_id=$1 OR warera_player_id=$2) ORDER BY discord_user_id,warera_player_id FOR UPDATE`,[row.discord_user_id,row.warera_player_id])).rows;
  const exact=conflicts.find(link=>link.discord_user_id===row.discord_user_id&&link.warera_player_id===row.warera_player_id);
  if(conflicts.some(link=>link.method==='company_verified'&&link!==exact)){
    await tx.query(`UPDATE warera_verification_attempts SET check_lease_token=NULL,check_lease_expires_at=NULL,last_result='verified_identity_conflict' WHERE id=$1`,[row.id]);
    await audit(tx,row.origin_guild_id,row.discord_user_id,'verification_identity_conflict',{attemptId:row.id,playerId:row.warera_player_id});return {status:'identity_conflict'};
  }
  const displaced=conflicts.filter(link=>link!==exact);
  for(const link of displaced){
    await tx.query(`UPDATE warera_global_links SET unlinked_at=$2,unlinked_by=$3,unlink_reason='superseded by company ownership proof' WHERE id=$1`,[link.id,now,row.discord_user_id]);
    await tx.query(`UPDATE warera_guild_memberships SET state='inactive',updated_at=$2 WHERE discord_user_id=$1`,[link.discord_user_id,now]);
    await tx.query(`UPDATE warera_approval_requests SET status='cancelled',updated_at=$2,decision_reason='identity link changed' WHERE discord_user_id=$1 AND status='pending'`,[link.discord_user_id,now]);
    await audit(tx,row.origin_guild_id,row.discord_user_id,'global_link_displaced_by_proof',{oldLinkId:link.id,playerId:link.warera_player_id,method:link.method});
  }
  if(exact)await tx.query(`UPDATE warera_global_links SET method='company_verified',company_id=$2,verification_attempt_id=$3,verified_at=$4,player_username=$5 WHERE id=$1`,[exact.id,input.companyId,row.id,now,row.player_username]);
  else await tx.query(`INSERT INTO warera_global_links(discord_user_id,warera_player_id,player_username,linked_at,method,company_id,verification_attempt_id,verified_at,verified_in_guild)
   VALUES($1,$2,$3,$4,'company_verified',$5,$6,$4,$7)`,[row.discord_user_id,row.warera_player_id,row.player_username,now,input.companyId,row.id,row.origin_guild_id]);
  await tx.query(`UPDATE warera_verification_attempts SET status='verified',verified_company_id=$2,closed_at=$3,last_result='company_owner_code_match',check_lease_token=NULL,check_lease_expires_at=NULL WHERE id=$1`,[row.id,input.companyId,now]);
  const membership=await requestCitizenshipMembershipTx(tx,{guildId:row.origin_guild_id,discordUserId:row.discord_user_id,playerId:row.warera_player_id,playerUsername:row.player_username,now});
  await audit(tx,row.origin_guild_id,row.discord_user_id,'global_account_link_verified',{attemptId:row.id,playerId:row.warera_player_id,companyId:input.companyId,approvalRequestId:membership.requestId,approvalState:membership.state});
  return {status:exact?'already_linked':'linked',playerId:row.warera_player_id,guildMembershipState:membership.state};
 });
}

/** Reuses a verified global identity in a new guild without repeating company proof. */
export async function activateGlobalLinkForGuild(db:TransactionDatabase,input:{guildId:string;discordUserId:string;now?:Date}):Promise<{status:'pending'|'approved'|'not_linked'|'unverified'}>{
 const now=input.now??new Date();return inTransaction(db,async tx=>{
  const link=(await tx.query<{warera_player_id:string;player_username:string|null;method:string}>(`SELECT warera_player_id,player_username,method FROM warera_global_links WHERE discord_user_id=$1 AND unlinked_at IS NULL FOR SHARE`,[input.discordUserId])).rows[0];
  if(!link)return {status:'not_linked'};if(link.method!=='company_verified')return {status:'unverified'};
  const result=await requestCitizenshipMembershipTx(tx,{guildId:input.guildId,discordUserId:input.discordUserId,playerId:link.warera_player_id,playerUsername:link.player_username,now});
  await audit(tx,input.guildId,input.discordUserId,'global_link_used_in_guild',{playerId:link.warera_player_id,membershipState:result.state,requestId:result.requestId});
  return {status:result.state};
 });
}

export async function unlinkGlobalAccount(db:TransactionDatabase,input:{discordUserId:string;guildId:string;now?:Date}):Promise<{playerId:string;guildIds:string[]}|null>{
 const now=input.now??new Date();return inTransaction(db,async tx=>{
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`warera-global-discord:${input.discordUserId}`]);
  const link=(await tx.query<{id:string;warera_player_id:string}>(`SELECT id,warera_player_id FROM warera_global_links WHERE discord_user_id=$1 AND unlinked_at IS NULL FOR UPDATE`,[input.discordUserId])).rows[0];if(!link)return null;
  const guilds=(await tx.query<{guild_id:string}>('SELECT guild_id FROM warera_guild_memberships WHERE discord_user_id=$1',[input.discordUserId])).rows.map(r=>r.guild_id);
  await tx.query(`UPDATE warera_global_links SET unlinked_at=$2,unlinked_by=$3,unlink_reason='self_unlink' WHERE id=$1`,[link.id,now,input.discordUserId]);
  await tx.query(`UPDATE warera_guild_memberships SET state='inactive',updated_at=$2 WHERE discord_user_id=$1`,[input.discordUserId,now]);
  await tx.query(`UPDATE warera_verification_attempts SET status='cancelled',closed_at=$2,last_result='global_account_unlinked',check_lease_token=NULL,check_lease_expires_at=NULL WHERE discord_user_id=$1 AND status='pending'`,[input.discordUserId,now]);
  await tx.query(`UPDATE warera_approval_requests SET status='cancelled',updated_at=$2,decision_reason='account unlinked' WHERE discord_user_id=$1 AND status='pending'`,[input.discordUserId,now]);
  for(const guildId of new Set([input.guildId,...guilds]))await audit(tx,guildId,input.discordUserId,'global_account_unlinked',{playerId:link.warera_player_id});
  return {playerId:link.warera_player_id,guildIds:[...new Set(guilds)]};
 });
}

async function audit(tx:TransactionClient,guildId:string,actorId:string,eventType:string,details:Record<string,unknown>):Promise<void>{
 await tx.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,$3,$4)`,[guildId,actorId,eventType,details]);
}


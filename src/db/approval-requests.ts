import { randomUUID } from 'node:crypto';
import { inTransaction, TransactionClient, TransactionDatabase } from './transactions.js';

export type ApprovalRequestType = 'citizenship_verification' | 'embassy_application' | string;
export type ApprovalRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export interface ApprovalRequest {
  id: string; guildId: string; requestType: ApprovalRequestType; discordUserId: string; playerId: string; playerUsername: string | null;
  countryId: string | null; payload: Record<string, unknown>; status: ApprovalRequestStatus; requestedAt: Date; reviewChannelId: string | null;
}
interface RequestRow { id: string; guild_id: string; request_type: string; discord_user_id: string; warera_player_id: string; player_username: string | null; country_id: string | null; payload: Record<string, unknown>; status: ApprovalRequestStatus; requested_at: Date; review_channel_id: string | null }
const mapRequest = (r: RequestRow): ApprovalRequest => ({ id: r.id, guildId: r.guild_id, requestType: r.request_type, discordUserId: r.discord_user_id, playerId: r.warera_player_id, playerUsername: r.player_username, countryId: r.country_id, payload: r.payload, status: r.status, requestedAt: r.requested_at, reviewChannelId: r.review_channel_id });
export interface ApprovalSettings { enabled: boolean; reviewChannelId: string | null; notificationTemplate: string; reviewerRoleIds: string[]; trustedBotAdminRoleIds: string[] }

export async function getApprovalSettings(db: TransactionDatabase, guildId: string): Promise<ApprovalSettings> {
  const result = await db.query<{ enabled: boolean; review_channel_id: string | null; notification_template: string; reviewer_role_ids: string[]; trusted_bot_admin_role_ids: string[] }>(
    'SELECT enabled,review_channel_id,notification_template,reviewer_role_ids,trusted_bot_admin_role_ids FROM warera_approval_settings WHERE guild_id=$1', [guildId]);
  const row = result.rows[0]; return row ? { enabled: row.enabled, reviewChannelId: row.review_channel_id, notificationTemplate: row.notification_template, reviewerRoleIds: row.reviewer_role_ids, trustedBotAdminRoleIds: row.trusted_bot_admin_role_ids }
    : { enabled: false, reviewChannelId: null, notificationTemplate: '', reviewerRoleIds: [], trustedBotAdminRoleIds: [] };
}

export async function setApprovalSettings(db: TransactionDatabase, input: ApprovalSettings & { guildId: string; actorId: string }): Promise<void> {
  await inTransaction(db, async tx => {
    await tx.query(`INSERT INTO warera_approval_settings(guild_id,enabled,review_channel_id,notification_template,reviewer_role_ids,trusted_bot_admin_role_ids)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(guild_id) DO UPDATE SET enabled=EXCLUDED.enabled,review_channel_id=EXCLUDED.review_channel_id,
      notification_template=EXCLUDED.notification_template,reviewer_role_ids=EXCLUDED.reviewer_role_ids,trusted_bot_admin_role_ids=EXCLUDED.trusted_bot_admin_role_ids,updated_at=now()`,
    [input.guildId,input.enabled,input.reviewChannelId,input.notificationTemplate,input.reviewerRoleIds,input.trustedBotAdminRoleIds]);
    await tx.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'approval_settings_updated',$3)`,
      [input.guildId,input.actorId,{ enabled: input.enabled, reviewChannelId: input.reviewChannelId, reviewerRoleCount: input.reviewerRoleIds.length }]);
  });
}

export interface CreateApprovalInput { guildId: string; requestType: ApprovalRequestType; discordUserId: string; playerId: string; playerUsername: string | null; countryId?: string | null; payload?: Record<string, unknown>; now?: Date }
export interface CreateApprovalResult { request: ApprovalRequest; created: boolean; autoApproved: boolean }
export async function createApprovalRequest(db: TransactionDatabase, input: CreateApprovalInput): Promise<CreateApprovalResult> {
  return inTransaction(db, tx => createApprovalRequestTx(tx, input));
}
export async function createApprovalRequestTx(tx: TransactionClient, input: CreateApprovalInput): Promise<CreateApprovalResult> {
  const now = input.now ?? new Date();
  const settings = (await tx.query<{ enabled: boolean; review_channel_id: string | null }>('SELECT enabled,review_channel_id FROM warera_approval_settings WHERE guild_id=$1 FOR SHARE', [input.guildId])).rows[0];
  const enabled = settings?.enabled ?? false;
  const existing = (await tx.query<RequestRow>(`SELECT * FROM warera_approval_requests WHERE guild_id=$1 AND request_type=$2 AND discord_user_id=$3 AND status='pending' FOR UPDATE`, [input.guildId,input.requestType,input.discordUserId])).rows[0];
  if (existing) return { request: mapRequest(existing), created: false, autoApproved: false };
  const id = randomUUID();
  const status: ApprovalRequestStatus = enabled ? 'pending' : 'approved';
  const row = (await tx.query<RequestRow>(`INSERT INTO warera_approval_requests(id,guild_id,request_type,discord_user_id,warera_player_id,player_username,country_id,payload,status,requested_at,decided_at,review_channel_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz,CASE WHEN $9='approved' THEN $10::timestamptz ELSE NULL::timestamptz END,$11) RETURNING *`,
    [id,input.guildId,input.requestType,input.discordUserId,input.playerId,input.playerUsername,input.countryId ?? null,input.payload ?? {},status,now,settings?.review_channel_id ?? null])).rows[0]!;
  if (input.requestType === 'citizenship_verification') await tx.query(`INSERT INTO warera_guild_memberships(guild_id,discord_user_id,state,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT(guild_id,discord_user_id) DO UPDATE SET state=EXCLUDED.state,updated_at=EXCLUDED.updated_at`, [input.guildId,input.discordUserId,enabled?'pending':'approved',now]);
  const eventType = enabled ? 'notify_reviewers' : 'apply_approved_request';
  await tx.query(`INSERT INTO warera_approval_outbox(request_id,event_type,payload) VALUES($1,$2,$3) ON CONFLICT(request_id,event_type) DO NOTHING`, [id,eventType,{ playerUrl: `https://app.warera.io/user/${input.playerId}`, requestType: input.requestType }]);
  if (!enabled) await tx.query(`INSERT INTO warera_approval_outbox(request_id,event_type,payload) VALUES($1,'notify_requester',$2) ON CONFLICT(request_id,event_type) DO NOTHING`, [id,{ result: 'approved' }]);
  await tx.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,$3,$4)`, [input.guildId,input.discordUserId,enabled?'approval_request_created':'approval_request_auto_approved',{ requestId:id, requestType:input.requestType, playerId:input.playerId, countryId:input.countryId ?? null }]);
  return { request: mapRequest(row), created: true, autoApproved: !enabled };
}

export interface MembershipRequestResult { state:'pending'|'approved'; requestId:string|null; created:boolean }
/** Creates a guild-local citizenship decision for a globally verified account. Already-approved membership is never downgraded by another `/link` action. */
export async function requestCitizenshipMembershipTx(tx:TransactionClient,input:{guildId:string;discordUserId:string;playerId:string;playerUsername:string|null;now?:Date}):Promise<MembershipRequestResult>{
 const member=(await tx.query<{state:string}>('SELECT state FROM warera_guild_memberships WHERE guild_id=$1 AND discord_user_id=$2 FOR UPDATE',[input.guildId,input.discordUserId])).rows[0];
 if(member?.state==='approved')return {state:'approved',requestId:null,created:false};
 if(member?.state==='pending'){
  const pending=(await tx.query<{id:string}>(`SELECT id FROM warera_approval_requests WHERE guild_id=$1 AND request_type='citizenship_verification' AND discord_user_id=$2 AND status='pending' FOR UPDATE`,[input.guildId,input.discordUserId])).rows[0];
  if(pending)return {state:'pending',requestId:pending.id,created:false};
 }
 const result=await createApprovalRequestTx(tx,{...input,requestType:'citizenship_verification'});
 return {state:result.autoApproved?'approved':'pending',requestId:result.request.id,created:result.created};
}

export type DecideApprovalResult = { ok: true; request: ApprovalRequest } | { ok: false; reason: 'not_found'|'not_pending'|'embassy_revalidation_required' };
export async function decideApprovalRequest(db: TransactionDatabase, input: { guildId: string; requestId: string; reviewerId: string; approve: boolean; reason?: string; freshEmbassyEligibility?: boolean; now?: Date }): Promise<DecideApprovalResult> {
  return inTransaction(db, async tx => {
    const row = (await tx.query<RequestRow>('SELECT * FROM warera_approval_requests WHERE guild_id=$1 AND id=$2 FOR UPDATE',[input.guildId,input.requestId])).rows[0];
    if (!row) return { ok:false, reason:'not_found' };
    if (row.status !== 'pending') return { ok:false, reason:'not_pending' };
    if (input.approve && row.request_type === 'embassy_application' && input.freshEmbassyEligibility !== true) return { ok:false, reason:'embassy_revalidation_required' };
    const now=input.now??new Date(); const status=input.approve?'approved':'rejected';
    const updated=(await tx.query<RequestRow>(`UPDATE warera_approval_requests SET status=$3,decided_at=$4,reviewer_discord_id=$5,decision_reason=$6,updated_at=$4 WHERE guild_id=$1 AND id=$2 AND status='pending' RETURNING *`,[input.guildId,input.requestId,status,now,input.reviewerId,input.reason??null])).rows[0]!;
    if (row.request_type==='citizenship_verification') await tx.query('UPDATE warera_guild_memberships SET state=$3,updated_at=$4 WHERE guild_id=$1 AND discord_user_id=$2',[input.guildId,row.discord_user_id,input.approve?'approved':'rejected',now]);
    await tx.query(`INSERT INTO warera_approval_outbox(request_id,event_type,payload) VALUES($1,$2,$3) ON CONFLICT(request_id,event_type) DO UPDATE SET status='pending',attempts=0,available_at=now(),last_error=NULL,updated_at=now()`,[row.id,input.approve?'apply_approved_request':'notify_requester',{ result:status,requestType:row.request_type,countryId:row.country_id }]);
    if (!input.approve) await tx.query(`INSERT INTO warera_approval_outbox(request_id,event_type,payload) VALUES($1,'notify_requester',$2) ON CONFLICT(request_id,event_type) DO UPDATE SET status='pending',attempts=0,available_at=now(),last_error=NULL,updated_at=now()`,[row.id,{result:'rejected'}]);
    await tx.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,$3,$4)`,[input.guildId,input.reviewerId,input.approve?'approval_request_approved':'approval_request_rejected',{requestId:row.id,requestType:row.request_type,playerId:row.warera_player_id,reason:input.reason??null}]);
    return {ok:true,request:mapRequest(updated)};
  });
}

export async function listPendingApprovalRequests(db: TransactionDatabase,guildId:string,limit=100):Promise<ApprovalRequest[]> {
  const result=await db.query<RequestRow>(`SELECT * FROM warera_approval_requests WHERE guild_id=$1 AND status='pending' ORDER BY requested_at,id LIMIT $2`,[guildId,Math.max(1,Math.min(100,limit))]);
  return result.rows.map(mapRequest);
}

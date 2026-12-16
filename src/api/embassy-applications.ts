import { WarEraClient } from './client.js';
import { PlayerProfileService } from './player-profiles.js';
import { WarEraOrganizationClient } from './organizations.js';
import { TransactionDatabase } from '../db/transactions.js';
import { createApprovalRequest } from '../db/approval-requests.js';
import { evaluateEmbassyEligibility } from '../domain/embassy.js';

export type EmbassyApplyResult =
 | {status:'created'|'already_pending'|'auto_approved';requestId:string;countryId:string;positions:string[]}
 | {status:'not_linked'|'unverified_link'|'not_eligible'|'unknown';reason:string};
interface GlobalRow {warera_player_id:string;player_username:string|null;method:string}
export class EmbassyApplicationService {
 private readonly profiles:PlayerProfileService;private readonly organizations:WarEraOrganizationClient;
 constructor(private readonly api:WarEraClient,private readonly db:TransactionDatabase){this.profiles=new PlayerProfileService(api);this.organizations=new WarEraOrganizationClient(api);}
 async apply(guildId:string,discordUserId:string):Promise<EmbassyApplyResult>{
  const link=(await this.db.query<GlobalRow>(`SELECT warera_player_id,player_username,method FROM warera_global_links WHERE discord_user_id=$1 AND unlinked_at IS NULL`,[discordUserId])).rows[0];
  if(!link)return {status:'not_linked',reason:'global_account_link_required'};
  if(link.method!=='company_verified')return {status:'unverified_link',reason:'company_ownership_proof_required'};
  const profile=await this.profiles.fetch(link.warera_player_id);if(profile.status!=='ok')return {status:'unknown',reason:profile.status==='incomplete'?profile.reason:profile.status};
  const country=profile.data.player.fields.countryId.evidence;if(country.state!=='present')return {status:'unknown',reason:'current_player_country_unavailable'};
  // Fetch the current official government directly. Snapshots are deliberately not consulted for eligibility.
  const government=await this.organizations.getGovernment(country.value);if(government.status!=='ok')return {status:'unknown',reason:government.status==='incomplete'?government.reason:government.status};
  const eligibility=evaluateEmbassyEligibility(profile.data.player,government.data);
  if(eligibility.evidence==='unknown')return {status:'unknown',reason:eligibility.reason};
  if(eligibility.evidence!=='qualifies'||!eligibility.countryId)return {status:'not_eligible',reason:eligibility.reason};
  const result=await createApprovalRequest(this.db,{guildId,requestType:'embassy_application',discordUserId,playerId:link.warera_player_id,playerUsername:link.player_username,countryId:eligibility.countryId,payload:{positions:eligibility.positions,governmentSource:'government.getByCountryId'}});
  return {status:result.autoApproved?'auto_approved':result.created?'created':'already_pending',requestId:result.request.id,countryId:eligibility.countryId,positions:eligibility.positions};
 }
}

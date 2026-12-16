import { z } from 'zod';
import { WarEraClient } from '../api/client.js';
import { WarEraOrganizationClient } from '../api/organizations.js';
import { PlayerProfileService } from '../api/player-profiles.js';
import { OrganizationRepository } from '../db/organizations.js';
import { PlayerProfileRepository } from '../db/player-profiles.js';
import { WarEraCompanyVerifier } from '../api/company-verification.js';
import { EmbassyApplicationService } from '../api/embassy-applications.js';
import { activateGlobalLinkForGuild, beginVerificationCheck, completeAccountVerification, finishVerificationCheck, getPendingVerificationAttempt, startVerificationAttempt, unlinkGlobalAccount } from '../db/account-linking.js';
import { decideApprovalRequest, getApprovalSettings, listPendingApprovalRequests, setApprovalSettings } from '../db/approval-requests.js';
import { evaluateEmbassyEligibility } from '../domain/embassy.js';
import { TransactionDatabase } from '../db/transactions.js';
import { botMessages, localeFromUnknown, type BotLocale } from './messages.js';
import { findBooleanOption, findOption, type DiscordInteraction, type DiscordOption } from './commands.js';
import { COMMUNITY_KINDS, ROLE_MAPPING_KINDS, mappingAllowed, mappingKey, parseGuildBotConfig, removeGuildRoleMapping, setGuildCommunity, setGuildRoleMapping, type CommunityKind, type RoleMappingKind } from './guild-config.js';

export interface BotDatabase {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
  playerProfiles: PlayerProfileRepository;
  organizations: OrganizationRepository;
}
export interface ReplyPort { reply(interaction: { id: string; token: string }, content: string, ephemeral?: boolean): Promise<void>; defer(interaction: { id: string; token: string }): Promise<void>; editReply(interaction: { application_id: string; token: string }, content: string | {content:string;components:unknown[]}): Promise<void>; validateAssignableRole(guildId: string, roleId: string): Promise<'ok' | 'unavailable' | 'unsafe' | 'hierarchy'> }
export interface BotHandlerOptions { api: WarEraClient; db: BotDatabase; discord: ReplyPort; log?: (message: string) => void }

const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const obj = z.object({ _id: z.string(), name: z.string().optional(), code: z.string().optional() }).passthrough();
const searchResult = z.object({ userIds: z.array(z.string()), hasData: z.boolean().optional() }).passthrough();
const evidenceText = (field: { evidence: { state: string; value?: unknown } }, locale: BotLocale): string => {
  if (field.evidence.state === 'present') return String(field.evidence.value);
  if (field.evidence.state === 'null') return locale === 'ar' ? 'لا يوجد' : 'None';
  return locale === 'ar' ? 'غير متاح' : 'Unknown';
};
const values = (field: { evidence: { state: string; value?: unknown } }, locale: BotLocale): string =>
  field.evidence.state === 'present' && Array.isArray(field.evidence.value) ? (field.evidence.value.length ? field.evidence.value.join(', ') : (locale === 'ar' ? 'لا يوجد' : 'None')) : evidenceText(field, locale);
const clip = (value: string, max = 1800) => value.length > max ? `${value.slice(0, max - 1)}…` : value;

export function createInteractionHandler(options: BotHandlerOptions) {
  const profileService = new PlayerProfileService(options.api);
  const orgService = new WarEraOrganizationClient(options.api);
  const log = options.log ?? (() => undefined);
  return async (interaction: DiscordInteraction): Promise<void> => {
    if (interaction.type !== 2 && interaction.type !== 3) return;
    if (!interaction.data || (interaction.type===2&&!interaction.data.name)) return;
    let deferred = false;
    const reply = async (content: string) => deferred
      ? options.discord.editReply(interaction, content)
      : options.discord.reply(interaction, content);
    try { await options.discord.defer(interaction); deferred = true; }
    catch (error) { log(`interaction_defer_failed:${error instanceof Error ? error.message : 'unknown'}`); return; }
    const guildId = interaction.guild_id;
    let locale: BotLocale = 'en';
    if (guildId) {
      try {
        const result = await options.db.query<{ locale: string }>('SELECT locale FROM warera_guilds WHERE guild_id=$1', [guildId]);
        locale = localeFromUnknown(result.rows[0]?.locale);
      } catch (error) { log(`guild_locale_read_failed:${error instanceof Error ? error.message : 'unknown'}`); }
    }
    const t = botMessages(locale);
    if (!guildId) { await reply(t.noGuild); return; }
    const command = interaction.type===3?'link':interaction.data.name!;
    const sub = interaction.type===3?(interaction.data.custom_id==='warera_link_check'?'check':undefined):interaction.data.options?.find(item => item.type === 1 || item.options)?.name;
    const args: readonly DiscordOption[] = interaction.data.options ?? [];
    const canManageServer = () => { try { const permissions = BigInt(interaction.member?.permissions ?? '0'); return (permissions & 0x20n) !== 0n || (permissions & 0x8n) !== 0n; } catch { return false; } };
    if ((command === 'server' || command === 'role-map') && !canManageServer()) { await reply(t.denied); return; }
    const actorId = interaction.member?.user?.id ?? interaction.user?.id ?? 'unknown';
    const txDb = options.db as BotDatabase & TransactionDatabase;
    const loadConfig = async () => {
      const result = await options.db.query<{ config: unknown }>('SELECT config FROM warera_guilds WHERE guild_id=$1', [guildId]);
      return parseGuildBotConfig(result.rows[0]?.config);
    };
    const auditDb = { query: async (sql: string, params?: unknown[]) => options.db.query(sql, params) };
    try {
      if (command === 'link') {
        if (!['start','check','status','unlink'].includes(sub ?? '')) { await reply(t.unknown); return; }
        if (sub === 'start') {
          const playerId = findOption(args,'player_id'); if (!playerId || !id.safeParse(playerId).success) { await reply(t.unknown); return; }
          const linked=(await options.db.query<{warera_player_id:string;method:string}>('SELECT warera_player_id,method FROM warera_global_links WHERE discord_user_id=$1 AND unlinked_at IS NULL',[actorId])).rows[0];
          if (linked?.method === 'company_verified') {
            if (linked.warera_player_id !== playerId) { await reply(locale==='ar'?'حساب Discord مرتبط بحساب WarEra آخر.':'This Discord account is linked to a different WarEra player.'); return; }
            const reused=await activateGlobalLinkForGuild(txDb,{guildId,discordUserId:actorId});
            await reply(locale==='ar'?`تم التعرف على الربط العالمي. حالة العضوية في هذا السيرفر: ${reused.status}.`:`Global link recognized. This guild membership is ${reused.status}.`); return;
          }
          const fetched=await profileService.refresh(playerId,options.db.playerProfiles);
          if(fetched.status!=='ok'){await reply(fetched.status==='not_found'?t.notFound:t.unknown);return;}
          const username=fetched.data.player.fields.username.evidence.state==='present'?fetched.data.player.fields.username.evidence.value:null;
          const started=await startVerificationAttempt(txDb,{guildId,discordUserId:actorId,playerId,playerUsername:username});
          if(started.status!=='created'){await reply(started.status==='rate_limited'?(locale==='ar'?'تم تجاوز حد المحاولات اليومي.':'Daily verification attempt limit reached.'):(locale==='ar'?'تعذر بدء التحقق بسبب ربط أو محاولة متعارضة.':'Could not start verification because an identity or attempt conflicts.'));return;}
          const content=locale==='ar'?`ضع هذا الرمز داخل اسم شركة تملكها ثم اضغط «تم». الرمز يظهر مرة واحدة: **${started.code}**\nتنتهي المحاولة بعد 30 دقيقة. إثبات الملكية ما زال مقفولًا إلى حين تأكيد موثوقية API.`:`Add this code to the name of a company you own, then press Done. The code is shown once: **${started.code}**\nExpires in 30 minutes. Ownership verification remains gated pending API confirmation.`;
          await options.discord.editReply(interaction,{content,components:[{type:1,components:[{type:2,style:1,label:locale==='ar'?'تم':'Done',custom_id:'warera_link_check'}]}]});return;
        }
        if (sub==='status') { const attempt=await getPendingVerificationAttempt(txDb,actorId); const global=(await options.db.query<{warera_player_id:string;method:string}>('SELECT warera_player_id,method FROM warera_global_links WHERE discord_user_id=$1 AND unlinked_at IS NULL',[actorId])).rows[0]; await reply(global?`Global link: ${global.method} · ${global.warera_player_id}`:attempt?`Verification pending for ${attempt.playerId}; expires ${attempt.expiresAt.toISOString()}.`:(locale==='ar'?'لا يوجد ربط أو تحقق معلق.':'No global link or pending verification.'));return; }
        if (sub==='unlink') { const removed=await unlinkGlobalAccount(txDb,{guildId,discordUserId:actorId}); await reply(removed?(locale==='ar'?'تم فك الربط العالمي وتسجيل العملية.':'Global account unlinked and audited.'):(locale==='ar'?'لا يوجد حساب مرتبط.':'No linked account.'));return; }
        const attempt=await getPendingVerificationAttempt(txDb,actorId); if(!attempt){await reply(locale==='ar'?'لا يوجد تحقق معلق.':'No pending verification.');return;}
        const begun=await beginVerificationCheck(txDb,{attemptId:attempt.id,discordUserId:actorId}); if(!begun.ok){await reply(`Verification check: ${begun.reason}.`);return;}
        const enabled=process.env.WARERA_COMPANY_VERIFICATION_ENABLED==='true'&&process.env.WARERA_COMPANY_OWNERSHIP_CONFIRMED==='true';
        const proof=await new WarEraCompanyVerifier(options.api,enabled).verifyOwnedCompanyCode(attempt.playerId,attempt.id,attempt.codeHash);
        if(proof.status==='verified'){
          const result=await completeAccountVerification(txDb,{attemptId:attempt.id,discordUserId:actorId,leaseToken:begun.leaseToken,companyId:proof.companyId});
          await reply(result.status==='linked'||result.status==='already_linked'?`Ownership verified. Global link ${result.status}; guild membership ${result.guildMembershipState}.`:`Verification conflict: ${result.status}.`);return;
        }
        await finishVerificationCheck(txDb,{attemptId:attempt.id,discordUserId:actorId,leaseToken:begun.leaseToken,result:proof.status==='unknown'?proof.reason:'code_not_found',consumeCheck:proof.status==='not_found'});
        await reply(proof.status==='unknown'?`${t.unknown} (${proof.reason})`:locale==='ar'?'لم يظهر الرمز في بيانات شركة مكتملة. يمكنك المحاولة مجددًا.':'Code not found in a complete company listing. You can try again.');return;
      }
      if(command==='embassy'&&sub==='apply'){
        const result=await new EmbassyApplicationService(options.api,txDb).apply(guildId,actorId);
        if(result.status==='created'||result.status==='already_pending'||result.status==='auto_approved') await reply(`Embassy request ${result.status} · ${result.countryId} · ${result.positions.join(', ')} · ${result.requestId}`);
        else await reply(`Embassy application ${result.status}: ${'reason' in result ? result.reason : 'unknown'}`);return;
      }
      if(command==='approval'){
        const settings=await getApprovalSettings(txDb,guildId); const memberRoles=interaction.member?.roles??[];
        const reviewer=memberRoles.some(role=>settings.reviewerRoleIds.includes(role)||settings.trustedBotAdminRoleIds.includes(role));
        if(sub==='configure'){
          if(!canManageServer()){await reply(t.denied);return;}
          const enabled=findBooleanOption(args,'enabled')??false; const channel=findOption(args,'review_channel')??null;
          const roles=args.flatMap(o=>o.name==='reviewer_role'||o.name==='trusted_admin_role'?(typeof o.value==='string'?[o.value]:[]):[]);
          await setApprovalSettings(txDb,{guildId,actorId,enabled,reviewChannelId:channel,notificationTemplate:'{player} · {player_url} · {request_type}',reviewerRoleIds:roles.slice(0,1),trustedBotAdminRoleIds:roles.slice(1,2)});
          await reply(locale==='ar'?'تم حفظ إعدادات الموافقة. تأكد يدويًا أن قناة المراجعة خاصة بالمراجعين والبوت.':'Approval settings saved. Ensure the review channel is private to configured reviewers and the bot.');return;
        }
        if(!canManageServer()&&!reviewer){await reply(t.denied);return;}
        if(sub==='queue'){const rows=await listPendingApprovalRequests(txDb,guildId);await reply(rows.length?rows.map(r=>`${r.id} · ${r.requestType} · ${r.playerUsername??r.playerId} · <https://app.warera.io/user/${r.playerId}>`).join('\n'):'No pending requests.');return;}
        if(sub==='decide'){
          const requestId=findOption(args,'request_id');const approve=findBooleanOption(args,'approve')??false; if(!requestId){await reply(t.unknown);return;}
          const pending=await listPendingApprovalRequests(txDb,guildId);const target=pending.find(row=>row.id===requestId);
          let freshEmbassyEligibility=false;
          if(approve&&target?.requestType==='embassy_application'){
            const profile=await profileService.fetch(target.playerId);
            if(profile.status==='ok'&&profile.data.player.fields.countryId.evidence.state==='present'){
              const countryId=profile.data.player.fields.countryId.evidence.value;
              const government=await orgService.getGovernment(countryId);
              freshEmbassyEligibility=government.status==='ok'&&target.countryId===countryId&&evaluateEmbassyEligibility(profile.data.player,government.data).evidence==='qualifies';
            }
          }
          const note=findOption(args,'reason');
          const result=await decideApprovalRequest(txDb,{guildId,requestId,reviewerId:actorId,approve,freshEmbassyEligibility,...(note?{reason:note}:{})});
          await reply(result.ok?(approve?'Request approved. Any resulting role changes remain queued and are not applied by this runtime.':'Request rejected and audited.'):`Request decision refused: ${result.reason}.`);return;
        }
      }
      if (command === 'server' && sub === 'language') {
        const requested = findOption(args, 'value');
        if (requested !== 'en' && requested !== 'ar') { await reply(t.unknown); return; }
        await options.db.query(`INSERT INTO warera_guilds(guild_id,locale) VALUES($1,$2) ON CONFLICT(guild_id) DO UPDATE SET locale=EXCLUDED.locale,updated_at=now()`, [guildId, requested]);
        const actor = interaction.member?.user?.id ?? interaction.user?.id ?? null;
        await options.db.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'guild_locale_updated',$3)`, [guildId, actor, { locale: requested }]);
        await reply(botMessages(requested).languageSaved); return;
      }
      if (command === 'server' && sub === 'community') {
        const kind = findOption(args, 'type'); const entityId = findOption(args, 'entity_id');
        if (!kind || !COMMUNITY_KINDS.includes(kind as CommunityKind) || !entityId || !id.safeParse(entityId).success) { await reply(t.mappingInvalid); return; }
        const entitySchema = z.object({ _id: z.string(), name: z.string().optional(), country: z.string().optional() }).passthrough();
        const result = kind === 'country'
          ? await options.api.query('country.getCountryById', { countryId: entityId }, entitySchema)
          : kind === 'party'
            ? await options.api.query('party.getById', { partyId: entityId }, entitySchema)
            : await options.api.query('mu.getById', { muId: entityId }, entitySchema);
        if (result.status !== 'ok' || result.data._id !== entityId) { await reply(result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return; }
        await setGuildCommunity(auditDb, guildId, { kind: kind as CommunityKind, entityId, name: result.data.name ?? entityId }, actorId);
        await reply(botMessages(locale).communitySaved); return;
      }
      if (command === 'role-map') {
        const cfg = await loadConfig();
        if (!cfg.community) { await reply(t.mappingInvalid); return; }
        if (sub === 'list') {
          const rows = Object.entries(cfg.roleMappings).map(([key, role]) => `${key} → ${role}`);
          await reply(clip(t.mappings(`${cfg.community.kind}: ${cfg.community.name}`, rows))); return;
        }
        const kind = findOption(args, 'kind'); const entityId = findOption(args, 'entity_id');
        if (!kind || !ROLE_MAPPING_KINDS.includes(kind as RoleMappingKind)) { await reply(t.mappingInvalid); return; }
        const key = mappingKey(kind as RoleMappingKind, entityId);
        if (!mappingAllowed(cfg.community.kind, kind as RoleMappingKind, entityId)) { await reply(t.mappingInvalid); return; }
        if (sub === 'remove') { await removeGuildRoleMapping(auditDb, guildId, key, actorId); await reply(t.mappingRemoved); return; }
        if (sub === 'set') {
          const roleId = findOption(args, 'role');
          if (!roleId) { await reply(t.mappingInvalid); return; }
          if (cfg.community.kind === 'country' && entityId) {
            const organization = kind.startsWith('party_') || kind === 'party_member'
              ? await options.api.query('party.getById', { partyId: entityId }, z.object({ _id: z.string(), country: z.string() }).passthrough())
              : await options.api.query('mu.getById', { muId: entityId }, z.object({ _id: z.string(), country: z.string() }).passthrough());
            if (organization.status !== 'ok' || organization.data.country !== cfg.community.entityId) { await reply(organization.status === 'incomplete' ? t.unknown : t.mappingInvalid); return; }
          }
          const roleSafety = await options.discord.validateAssignableRole(guildId, roleId);
          if (roleSafety !== 'ok') { await reply(roleSafety === 'unavailable' ? t.error : t.mappingInvalid); return; }
          await setGuildRoleMapping(auditDb, guildId, key, roleId, actorId);
          await reply(botMessages(locale).mappingSaved); return;
        }
      }
      if (command === 'player' && sub === 'profile') {
        const playerId = findOption(args, 'player_id');
        if (!playerId || !id.safeParse(playerId).success) { await reply(t.unknown); return; }
        const result = await profileService.refresh(playerId, options.db.playerProfiles);
        if (result.status !== 'ok') { await reply(result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return; }
        const player = result.data.player;
        const line = (label: string, key: keyof typeof player.fields) => `${label}: ${evidenceText(player.fields[key], locale)}`;
        await reply(clip(t.profile(evidenceText(player.fields.username, locale), player.playerId, [line(locale === 'ar' ? 'الدولة' : 'Country', 'countryId'), line(locale === 'ar' ? 'المستوى' : 'Level', 'level'), line(locale === 'ar' ? 'الخبرة' : 'XP', 'xp'), line(locale === 'ar' ? 'الحزب' : 'Party ID', 'partyId'), line(locale === 'ar' ? 'الوحدة' : 'MU ID', 'muId')]))); return;
      }
      if (command === 'player' && sub === 'search') {
        const query = findOption(args, 'query');
        if (!query?.trim()) { await reply(t.unknown); return; }
        const result = await options.api.query('search.searchAnything', { searchText: query.trim() }, searchResult);
        if (result.status !== 'ok') { await reply(result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return; }
        const ids = result.data.userIds.slice(0, 5);
        const rows = await Promise.all(ids.map(async playerId => {
          const fetched = await profileService.refresh(playerId, options.db.playerProfiles);
          return fetched.status === 'ok' ? `• ${evidenceText(fetched.data.player.fields.username, locale)} · ${playerId}` : undefined;
        }));
        await reply(clip(t.search(rows.filter((row): row is string => !!row)))); return;
      }
      if (command === 'country' && sub === 'info') {
        const countryId = findOption(args, 'country_id');
        if (!countryId || !id.safeParse(countryId).success) { await reply(t.unknown); return; }
        const result = await options.api.query('country.getCountryById', { countryId }, obj);
        await reply(result.status === 'ok' ? clip(t.country(result.data.name ?? (locale === 'ar' ? 'دولة' : 'Country'), result.data._id, result.data.code ?? 'Unknown')) : result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return;
      }
      if (command === 'party' && sub === 'info') {
        const partyId = findOption(args, 'party_id'); if (!partyId || !id.safeParse(partyId).success) { await reply(t.unknown); return; }
        const result = await orgService.getParty(partyId);
        if (result.status !== 'ok') { await reply(result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return; }
        await options.db.organizations.save(result.data);
        const f = result.data.fields;
        await reply(clip(t.party(evidenceText(f.name, locale), result.data.id, evidenceText(f.countryId, locale), evidenceText(f.leader, locale), values(f.members, locale)))); return;
      }
      if (command === 'unit' && sub === 'info') {
        const muId = findOption(args, 'mu_id'); if (!muId || !id.safeParse(muId).success) { await reply(t.unknown); return; }
        const result = await orgService.getMu(muId);
        if (result.status !== 'ok') { await reply(result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return; }
        await options.db.organizations.save(result.data);
        const f = result.data.fields;
        await reply(clip(t.unit(evidenceText(f.name, locale), result.data.id, evidenceText(f.countryId, locale), evidenceText(f.ownerId, locale), values(f.commanderIds, locale), values(f.managerIds, locale), values(f.memberIds, locale)))); return;
      }
      if (command === 'government' && sub === 'info') {
        const countryId = findOption(args, 'country_id'); if (!countryId || !id.safeParse(countryId).success) { await reply(t.unknown); return; }
        const result = await orgService.getGovernment(countryId);
        if (result.status !== 'ok') { await reply(result.status === 'not_found' ? t.notFound : result.status === 'incomplete' ? t.unknown : t.error); return; }
        await options.db.organizations.save(result.data);
        const f = result.data.fields;
        const ministers = f.ministers.evidence.state === 'present' ? f.ministers.evidence.value.map(m => `${evidenceText(m.machineTitle, locale)}: ${evidenceText(m.user, locale)}`).join(', ') : evidenceText(f.ministers, locale);
        await reply(clip(t.government(result.data.id, evidenceText(f.president, locale), evidenceText(f.vicePresident, locale), values(f.congressMembers, locale), ministers))); return;
      }
      await reply(t.unknown);
    } catch (error) {
      log(`interaction_failed:${command}:${error instanceof Error ? error.message : 'unknown'}`);
      try { await reply(t.error); } catch (replyError) { log(`interaction_reply_failed:${replyError instanceof Error ? replyError.message : 'unknown'}`); }
    }
  };
}

import { z } from 'zod';
import { WarEraClient } from '../api/client.js';
import { WarEraOrganizationClient } from '../api/organizations.js';
import { PlayerProfileService } from '../api/player-profiles.js';
import { OrganizationRepository } from '../db/organizations.js';
import { PlayerProfileRepository } from '../db/player-profiles.js';
import { botMessages, localeFromUnknown, type BotLocale } from './messages.js';
import { findOption, type DiscordInteraction, type DiscordOption } from './commands.js';
import { COMMUNITY_KINDS, ROLE_MAPPING_KINDS, mappingAllowed, mappingKey, parseGuildBotConfig, removeGuildRoleMapping, setGuildCommunity, setGuildRoleMapping, type CommunityKind, type RoleMappingKind } from './guild-config.js';

export interface BotDatabase {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
  playerProfiles: PlayerProfileRepository;
  organizations: OrganizationRepository;
}
export interface ReplyPort { reply(interaction: { id: string; token: string }, content: string, ephemeral?: boolean): Promise<void>; defer(interaction: { id: string; token: string }): Promise<void>; editReply(interaction: { application_id: string; token: string }, content: string): Promise<void>; validateAssignableRole(guildId: string, roleId: string): Promise<'ok' | 'unavailable' | 'unsafe' | 'hierarchy'> }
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
    if (interaction.type !== 2 || !interaction.data?.name) return;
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
    const command = interaction.data.name;
    const sub = interaction.data.options?.find(item => item.type === 1 || item.options)?.name;
    const args: readonly DiscordOption[] = interaction.data.options ?? [];
    const canManageServer = () => { try { const permissions = BigInt(interaction.member?.permissions ?? '0'); return (permissions & 0x20n) !== 0n || (permissions & 0x8n) !== 0n; } catch { return false; } };
    if ((command === 'server' || command === 'role-map') && !canManageServer()) { await reply(t.denied); return; }
    const actorId = interaction.member?.user?.id ?? interaction.user?.id ?? 'unknown';
    const loadConfig = async () => {
      const result = await options.db.query<{ config: unknown }>('SELECT config FROM warera_guilds WHERE guild_id=$1', [guildId]);
      return parseGuildBotConfig(result.rows[0]?.config);
    };
    const auditDb = { query: async (sql: string, params?: unknown[]) => options.db.query(sql, params) };
    try {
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


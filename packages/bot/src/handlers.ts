import { randomBytes } from 'node:crypto';
import type { Fetched } from '@aon/core';
import type { HttpStats, PlayerIdentity, ProfileCard, StatsCard } from '@aon/core';
import { getProfileCardSettings, getProfileMessage,
  claimLink, ensureGuild, ensureGuildLink, findLinkForUser, forceLink, getGlobalLinkForUser, unlinkGlobalSelf, getGuildConfig, getLadder, listActiveLinks, listPendingLinks, listRoleMappings, reviewLink, unlinkWithRoles,
  getPendingAttemptForUser, audit, type Db, hasAdminRole, addRoleMapping, removeRoleMapping, getApprovalSettings, setApprovalSettings, updateGuildSettings, setEmbassyGeneralRole, setEmbassyCategory,
  setUnverifiedRole, setVerificationLog, setRoleLog, PanelChannelIsLogChannelError, listAdminRoles, addAdminRole, removeAdminRole } from '@aon/db';
import { publishEmbassyPanel, publishVerificationPanel, syncGuild, syncOneUser, type DiscordGateway, type PanelPublisher, type GameData, type GuildSyncDeps, type UserSyncResult } from '@aon/sync';
import { t, type Lang, type MsgKey } from './messages.js';
import { helpCard, label, notice, noticeText, cardReply } from './cards.js';
import { playerProfileUrl } from './application-messages.js';
import { buildProfileEmbed, type EmbedJson } from './profile-card.js';
import { awaitingApprovalNote, checkTicket, closeTicket, newCode, openTicket, replaceTicket } from './verification.js';
import { handleApplicationButton } from './applications.js';
import { EMBASSY_OPEN_BUTTON, handleEmbassyOpen, handleLegacyEmbassyButton } from './embassy.js';
import { describeSync, esc, gameFailure, removeGrantedRoles, syncDeps } from './shared.js';
import { buildGuildSyncEmbed, buildUserSyncEmbed, guildSyncFallbackText, type GuildSyncView } from './sync-embed.js';

const nowOf = (d: { now?: () => Date }): Date => (d.now ?? (() => new Date()))();
export interface Reply { content: string; buttons?: { id: string; label: string; primary?: boolean }[]; embed?: EmbedJson;
  /** Plain-text version of an embed reply: sent instead when the embed is invalid or Discord refuses it. */ fallback?: string }

/**
 * Pluggable ownership check run before a link is created. The default is NAME-ONLY: it accepts any existing game player, which does
 * NOT prove ownership (the game API is read-only). A stronger verifier (e.g. a challenge the player must put on their profile, or a
 * ticket reviewed by staff) can be supplied through BotDeps.verifier without changing the link tables or the sync engine.
 */
export interface OwnershipVerifier { id: string; verify(ctx: { guildId: string; discordUserId: string; playerId: string; username: string | null }): Promise<{ ok: true; proof: string } | { ok: false; reason: string }> }
export const nameOnlyVerifier: OwnershipVerifier = { id: 'name_only', async verify() { return { ok: true, proof: 'none' }; } };
/** What Discord told us about the caller in this interaction (display only; recorded with verification events so the history can show a name instead of an id). */
export interface DiscordNames { username?: string; displayName?: string }
export interface Invocation {
  guildId: string | null; guildName: string; userId: string; discordNames?: DiscordNames;
  /** Computed by Discord for this interaction (ManageGuild or Administrator). Authoritative; never taken from options. */
  canManageGuild: boolean;
  /** The caller's role ids in THIS server, as Discord reports them for this interaction (used for the trusted bot-administrator roles). Never taken from options. */
  memberRoleIds?: readonly string[];
  group: string | null; sub: string;
  str(name: string): string | undefined; user(name: string): string | undefined; bool(name: string): boolean | undefined; /** A role option's id (setup commands map offices to roles). */ role?(name: string): string | undefined; /** A channel option's id. */ channel?(name: string): string | undefined;
  /** `public: true` makes the (deferred) reply visible to the channel; everything else is private to the caller. */
  defer(opts?: { public?: boolean }): Promise<void>;
  /** Replies (or edits the deferred reply). Always ephemeral. */
  reply(r: Reply): Promise<void>;
  /** Posts in the channel as the bot itself, not as the (short-lived) interaction reply: a long result outlives the 15-minute window an editReply has. */
  announce?(r: Reply): Promise<void>;
}
export interface ModalSpec { id: string; title: string; fieldId: string; label: string; maxLength: number }
export interface ButtonInvocation {
  guildId: string | null; userId: string; discordNames?: DiscordNames; canManageGuild: boolean; memberRoleIds?: readonly string[]; customId: string;
  update(r: Reply): Promise<void>;
  /** Acknowledge now, answer later with `update` (Discord allows 3 s; game-API checks can take longer). */
  deferUpdate?(): Promise<void>;
  /** Private reply that leaves the clicked (public) message untouched. */
  deferReply?(): Promise<void>; reply?(r: Reply): Promise<void>;
  showModal?(m: ModalSpec): Promise<void>;
}
export interface ModalInvocation { guildId: string | null; userId: string; discordNames?: DiscordNames; customId: string; field(id: string): string; deferReply?(): Promise<void>; reply(r: Reply): Promise<void> }
export interface BotDeps {
  db: Db;
  game: GameData & {
    playerByName(u: string): Promise<Fetched<PlayerIdentity>>; playerProfile(id: string): Promise<Fetched<{ id: string; username: string | null }>>;
    playerCard(id: string): Promise<{ profile: Fetched<ProfileCard>; stats: Fetched<StatsCard> }>;
    /** Optional: display name of a country (null when unknown). */
    countryName?(id: string): Promise<string | null>;
    /** All companies of a player (`GET /players/{id}/companies`, paginated by the client). The proof of ownership is read from here only. */
    playerCompanies(id: string): Promise<Fetched<{ companies: { id: string | null; name: string }[] }>>;
  };
  /** Posts / edits / removes the verification panel message (supplied by the Discord adapter; absent in tests that do not need it). Shared with the dashboard. */
  panelPublisher?: PanelPublisher;
  /** Called after a verification event was recorded in the outbox so the delivery worker runs right away (optional; the worker also polls). */
  onVerificationEvent?: () => void;
  verifier?: OwnershipVerifier;
  /** Discord side of the application engine (review channels, DMs). Absent => applications are created dashboard-only. */
  reviewGateway?: import('@aon/sync').ReviewGateway;
  /** Discord side of the embassy feature (role / channel checks, channel access). Absent => the embassy ticket answers that it is unavailable and nothing is granted. */
  embassyGateway?: import('@aon/sync').EmbassyGateway;
  /** Wakes the application worker right after something changed (a new application, a decision) so Discord catches up in seconds, not minutes. */
  onApplicationChange?: () => void;
  /** Where relative avatar paths live (UNVERIFIED assumption about the game's media host; configurable). */
  mediaBaseUrl?: string;
  discord: DiscordGateway;
  now?: () => Date;
  httpStats?: () => HttpStats;
  log?: (m: string) => void;
  cooldownMs?: number;
}

type Pending =
  | { kind: 'link'; userId: string; playerId: string; username: string | null; expires: number }
  | { kind: 'unlink'; userId: string; name: string; expires: number }
  | { kind: 'force'; adminId: string; targetUserId: string; playerId: string; username: string | null; reason: string | undefined; replace: boolean; expires: number };

const pending = new Map<string, Pending>();
const cooldowns = new Map<string, number>();
const TTL_MS = 5 * 60_000;
const token = () => randomBytes(6).toString('hex');
function sweep(now: number) { for (const [k, v] of pending) if (v.expires < now) pending.delete(k); }
/** Most pending button tokens kept at once. A token is a five-minute confirmation (unlink, force-link); a busy server can pile them up between sweeps, so the
 * oldest is dropped rather than letting the map grow for the life of the process. Dropping one only means that confirmation has to be asked for again. */
const PENDING_MAX = 500;
function putPending(tk: string, p: Pending, now: number): void {
  if (pending.size >= PENDING_MAX) {
    sweep(now);
    while (pending.size >= PENDING_MAX) { const oldest = pending.keys().next().value; if (oldest === undefined) break; pending.delete(oldest); }
  }
  pending.set(tk, p);
}

/** Registers a freshly installed guild (idempotent). */
export async function onGuildInstalled(db: Db, guildId: string, name: string): Promise<void> {
  await ensureGuild(db, guildId, name);          // the optional military-rank system gets its 17 starter ranks only when an admin enables it
}

/** Most cooldown entries kept at once. One entry per member and command, and an expired one is worth nothing, so a busy server would otherwise keep a row
 * for every member who ever typed a command. Expired entries are dropped first; the oldest go next. */
const COOLDOWN_MAX = 5_000;
function onCooldown(deps: BotDeps, userId: string, scope: string): boolean {
  const now = (deps.now ?? (() => new Date()))().getTime();
  const window = deps.cooldownMs ?? 10_000;
  const key = `${scope}:${userId}`;
  const last = cooldowns.get(key);
  if (last !== undefined && now >= last && now - last < window) return true;   // a clock that moved backwards never blocks
  if (cooldowns.size >= COOLDOWN_MAX) {
    for (const [k, at] of cooldowns) if (now - at >= window) cooldowns.delete(k);
    while (cooldowns.size >= COOLDOWN_MAX) { const oldest = cooldowns.keys().next().value; if (oldest === undefined) break; cooldowns.delete(oldest); }
  }
  cooldowns.set(key, now);
  return false;
}

/**
 * Setting a server up from inside Discord. `/setup status` lists what is still missing and works on a server that was never configured;
 * `/setup office` maps a government office to a role and REFUSES a role the bot could never assign (at or above its own role, or managed by
 * Discord) — the check that the embassy grant needed and did not have.
 */
/** What `/setup office` says for the refusals an administrator can act on. Anything else keeps its code. */
const OFFICE_REFUSALS: Partial<Record<string, MsgKey>> = {
  INVALID_KIND: 'office_fail_invalid_kind', USE_DEDICATED: 'office_fail_use_dedicated', GAME_REF_REQUIRED: 'office_fail_game_ref',
  DISCORD_ROLE_INVALID: 'office_fail_role_invalid', ROLE_CONFLICT: 'office_fail_role_conflict', KIND_NOT_ALLOWED: 'office_fail_kind_not_allowed',
};

/** The refusal codes a settings write can carry, in the words the reply uses. A dashboard-only refusal (the panel channel doubling as the staff log) has no `code` of its own. */
const codeOf = (e: unknown): string => (e instanceof PanelChannelIsLogChannelError ? 'CHANNEL_IS_LOG_CHANNEL' : ((e as { code?: string })?.code ?? 'ERROR'));

async function handleSetup(deps: BotDeps, inv: Invocation, lang: Lang): Promise<void> {
  const guildId = inv.guildId;
  if (!guildId) return inv.reply(notice(lang, 'info', 'setup_guild_only'));
  if (!(inv.canManageGuild || (await hasAdminRole(deps.db, guildId, inv.memberRoleIds ?? [])))) return inv.reply(notice(lang, 'failure', 'not_admin'));
  if (inv.sub === 'country') {
    const country = (inv.str('country') ?? '').trim().toLowerCase();
    if (!country) return inv.reply(notice(lang, 'failure', 'setup_country_usage'));
    try { await updateGuildSettings(deps.db, guildId, { country_id: country }, inv.userId); }
    catch (e) { return inv.reply(notice(lang, 'failure', 'setup_settings_refused', { code: codeOf(e) })); }
    return inv.reply(notice(lang, 'success', 'setup_country_saved', { country: esc(country) }));
  }
  if (inv.sub === 'verification-channel') {
    const channelId = inv.channel?.('channel');
    if (!channelId) return inv.reply(notice(lang, 'failure', 'setup_channel_usage'));
    try { await updateGuildSettings(deps.db, guildId, { verification_channel_id: channelId }, inv.userId); }
    catch (e) { return inv.reply(notice(lang, 'failure', 'setup_settings_refused', { code: codeOf(e) })); }
    return inv.reply(notice(lang, 'success', 'setup_channel_saved', { channel: `<#${channelId}>` }));
  }
  if (inv.sub === 'general-role') {
    const roleId = inv.role?.('role');
    if (!roleId) return inv.reply(notice(lang, 'failure', 'setup_general_usage'));
    const assignable = await deps.discord.assignableRoles(guildId).catch(() => new Set<string>());
    if (!assignable.has(roleId)) return inv.reply(notice(lang, 'info', 'setup_role_too_high', { role: `<@&${roleId}>` }));
    const r = await setEmbassyGeneralRole(deps.db, { guildId, roleId, actor: inv.userId });
    return inv.reply({ content: r.ok ? t(lang, 'setup_general_saved', { role: `<@&${roleId}>` }) : t(lang, 'setup_office_failed', { code: r.code }) });
  }
  if (inv.sub === 'category') {
    const categoryId = inv.channel?.('category');
    if (!categoryId) return inv.reply(notice(lang, 'failure', 'setup_category_usage'));
    const r = await setEmbassyCategory(deps.db, { guildId, categoryId, actor: inv.userId });
    return inv.reply({ content: r.ok ? t(lang, 'setup_category_saved', { category: `<#${categoryId}>` }) : t(lang, 'setup_office_failed', { code: r.code }) });
  }
  // The server's own identity: the dashboard keeps these owner-level (Manage Server), and so does the command.
  if (inv.sub === 'community' || inv.sub === 'game-id') {
    if (!inv.canManageGuild) return inv.reply(notice(lang, 'info', 'setup_owner_only'));
    try {
      if (inv.sub === 'community') {
        const type = (inv.str('type') ?? '').trim();
        if (type !== 'country' && type !== 'party' && type !== 'military_unit' && type !== 'alliance') return inv.reply(notice(lang, 'failure', 'setup_community_usage'));
        await updateGuildSettings(deps.db, guildId, { community_type: type }, inv.userId);
        return inv.reply(notice(lang, 'success', 'setup_community_saved', { type }));
      }
      const kind = (inv.str('kind') ?? '').trim(); const id = (inv.str('id') ?? '').trim();
      if ((kind !== 'party' && kind !== 'unit' && kind !== 'alliance') || !id) return inv.reply(notice(lang, 'failure', 'setup_gameid_usage'));
      const patch = kind === 'party' ? { party_id: id } : kind === 'unit' ? { unit_id: id } : { alliance_id: id };
      await updateGuildSettings(deps.db, guildId, patch, inv.userId);
      return inv.reply(notice(lang, 'success', 'setup_gameid_saved', { kind, id: esc(id) }));
    } catch (e) { return inv.reply(notice(lang, 'failure', 'setup_settings_refused', { code: codeOf(e) })); }
  }
  if (inv.sub === 'language') {
    const next = (inv.str('language') ?? '').trim();
    if (next !== 'en' && next !== 'ar') return inv.reply(notice(lang, 'failure', 'setup_language_usage'));
    await updateGuildSettings(deps.db, guildId, { language: next }, inv.userId);
    return inv.reply({ content: t(next, 'setup_language_saved', { language: t(next, next === 'ar' ? 'setup_language_ar' : 'setup_language_en') }) });
  }
  if (inv.sub === 'unverified-role') {
    const state = (inv.str('state') ?? '').trim(); const roleId = inv.role?.('role');
    if (state !== 'on' && state !== 'off' && !roleId) return inv.reply(notice(lang, 'failure', 'setup_unverified_usage'));
    const on = state === 'off' ? false : !!roleId;
    if (on && !roleId) return inv.reply(notice(lang, 'failure', 'setup_unverified_usage'));
    const r = await setUnverifiedRole(deps.db, { guildId, enabled: on, roleId: on ? roleId! : null, actor: inv.userId });
    if (!r.ok) return inv.reply(notice(lang, 'failure', 'setup_unverified_failed', { code: r.code }));
    return inv.reply({ content: on ? t(lang, 'setup_unverified_saved', { role: `<@&${roleId}>` }) : t(lang, 'setup_unverified_off') });
  }
  if (inv.sub === 'log-channel') {
    const state = (inv.str('state') ?? '').trim(); const channelId = inv.channel?.('channel');
    if (state === 'off' || (!channelId && state !== 'on')) {
      if (state !== 'off') return inv.reply(notice(lang, 'failure', 'setup_log_usage'));
      const r = await setVerificationLog(deps.db, { guildId, enabled: false, channelId: null, actor: inv.userId });
      return inv.reply({ content: r.ok ? t(lang, 'setup_log_off') : t(lang, 'setup_log_failed', { code: r.code }) });
    }
    if (!channelId) return inv.reply(notice(lang, 'failure', 'setup_log_usage'));
    const r = await setVerificationLog(deps.db, { guildId, enabled: true, channelId, actor: inv.userId });
    return inv.reply({ content: r.ok ? t(lang, 'setup_log_saved', { ch: `<#${channelId}>` }) : t(lang, 'setup_log_failed', { code: r.code }) });
  }
  if (inv.sub === 'role-log') {
    const state = (inv.str('state') ?? '').trim(); const channelId = inv.channel?.('channel');
    if (state === 'off') {
      await setRoleLog(deps.db, { guildId, enabled: false, channelId: null, actor: inv.userId });
      return inv.reply(notice(lang, 'info', 'setup_rolelog_off'));
    }
    if (!channelId) return inv.reply(notice(lang, 'failure', 'setup_rolelog_usage'));
    await setRoleLog(deps.db, { guildId, enabled: true, channelId, actor: inv.userId });
    return inv.reply(notice(lang, 'success', 'setup_rolelog_saved', { ch: `<#${channelId}>` }));
  }
  if (inv.sub === 'sync') {
    const state = (inv.str('state') ?? '').trim(); const every = (inv.str('every') ?? '').trim();
    if (!state && !every) return inv.reply(notice(lang, 'failure', 'setup_sync_usage'));
    if (state && state !== 'on' && state !== 'off') return inv.reply(notice(lang, 'failure', 'setup_sync_usage'));
    if (every && every !== '3' && every !== '6' && every !== '12' && every !== '24') return inv.reply(notice(lang, 'failure', 'setup_sync_usage'));
    const patch: { auto_sync_enabled?: boolean; sync_interval_minutes?: number } = {};
    if (state) patch.auto_sync_enabled = state === 'on';
    if (every) patch.sync_interval_minutes = Number(every) * 60;
    await updateGuildSettings(deps.db, guildId, patch, inv.userId);
    const after = await getGuildConfig(deps.db, guildId);
    return inv.reply(notice(lang, 'success', 'setup_sync_saved', { state: t(lang, after?.autoSyncEnabled ? 'setup_sync_on' : 'setup_sync_off'), hours: Math.round((after?.syncIntervalMinutes ?? 0) / 60) }));
  }
  if (inv.sub === 'admin-role') {
    const action = (inv.str('action') ?? '').trim(); const roleId = inv.role?.('role');
    if (!action) {
      const rows = await listAdminRoles(deps.db, guildId);
      return inv.reply({ content: rows.length ? [t(lang, 'setup_admin_list'), ...rows.map((r) => `• <@&${r.roleId}>`)].join('\n') : t(lang, 'setup_admin_none') });
    }
    if (!roleId) return inv.reply(notice(lang, 'failure', 'setup_admin_usage'));
    if (action === 'add') {
      const r = await addAdminRole(deps.db, { guildId, roleId, actor: inv.userId });
      return inv.reply({ content: r.ok ? t(lang, 'setup_admin_added', { role: `<@&${roleId}>` }) : t(lang, 'setup_admin_failed', { code: r.code }) });
    }
    const removed = await removeAdminRole(deps.db, { guildId, roleId, actor: inv.userId });
    return inv.reply(notice(lang, removed ? 'success' : 'info', removed ? 'setup_admin_removed' : 'setup_admin_not_found', { role: `<@&${roleId}>` }));
  }
  if (inv.sub === 'roles') {
    const maps = await listRoleMappings(deps.db, guildId);
    if (!maps.length) return inv.reply(notice(lang, 'info', 'setup_roles_none'));
    const shown = maps.slice(0, 30).map((m) => `• \`${m.kind}\`${m.gameRef ? ` (${esc(m.gameRef)})` : ''} → <@&${m.discordRoleId}>`);
    if (maps.length > shown.length) shown.push(t(lang, 'setup_roles_more', { n: maps.length - shown.length }));
    return inv.reply({ content: [t(lang, 'setup_roles_title'), ...shown].join('\n') });
  }
  if (inv.sub === 'unmap') {
    const kind = (inv.str('office') ?? '').trim();
    if (!kind) return inv.reply(notice(lang, 'failure', 'setup_unmap_usage'));
    const same = (await listRoleMappings(deps.db, guildId)).filter((m) => m.kind === kind);
    if (!same.length) return inv.reply(notice(lang, 'info', 'setup_unmap_none', { office: esc(kind) }));
    if (same.length > 1) return inv.reply(notice(lang, 'failure', 'setup_unmap_ambiguous', { office: esc(kind), n: same.length }));
    const done = await removeRoleMapping(deps.db, { guildId, mappingId: same[0]!.id, actor: inv.userId });
    return inv.reply(notice(lang, done ? 'success' : 'info', done ? 'setup_unmap_done' : 'setup_unmap_none', { office: esc(kind) }));
  }
  if (inv.sub === 'approval') {
    const kind = (inv.str('kind') ?? '').trim(); const state = (inv.str('state') ?? '').trim();
    if ((kind !== 'embassy' && kind !== 'citizenship') || (state !== 'on' && state !== 'off')) return inv.reply(notice(lang, 'failure', 'setup_approval_usage'));
    const on = state === 'on';
    const saved = await setApprovalSettings(deps.db, kind === 'embassy' ? { guildId, actor: inv.userId, embassyApprovalRequired: on } : { guildId, actor: inv.userId, citizenshipApprovalRequired: on });
    if (!saved) return inv.reply(notice(lang, 'failure', 'setup_approval_failed'));
    return inv.reply(notice(lang, 'success', on ? 'setup_approval_on' : 'setup_approval_off', { kind: t(lang, kind === 'embassy' ? 'setup_approval_embassy' : 'setup_approval_citizenship') }));
  }
  if (inv.sub === 'panel') {   // the same publishers the dashboard's buttons call, so a command and the dashboard can never disagree
    const which = (inv.str('panel') ?? 'both').trim();
    if (which !== 'verification' && which !== 'embassy' && which !== 'both') return inv.reply(notice(lang, 'failure', 'setup_panel_usage'));
    await inv.defer();
    const pub = { db: deps.db, publisher: deps.panelPublisher, ...(deps.now ? { now: deps.now } : {}), ...(deps.log ? { log: deps.log } : {}) };
    const line = (name: string, r: Awaited<ReturnType<typeof publishVerificationPanel>>) => `• **${name}**: ${r.ok ? t(lang, r.action === 'edited' ? 'setup_panel_updated' : 'setup_panel_posted', { ch: r.channelId })
      : r.code === 'no_channel' ? t(lang, 'setup_panel_no_channel') : r.code === 'busy' ? t(lang, 'setup_panel_busy')
      : r.code === 'missing_permissions' && r.missing?.length ? t(lang, 'setup_panel_perms', { perms: r.missing.join(', ') }) : t(lang, 'setup_panel_failed')}`;
    const lines: string[] = [];
    if (which !== 'embassy') lines.push(line(t(lang, 'setup_panel_verification'), await publishVerificationPanel(pub, { guildId, actorId: inv.userId, source: 'command' })));
    if (which !== 'verification') lines.push(line(t(lang, 'setup_panel_embassy'), await publishEmbassyPanel(pub, { guildId, actorId: inv.userId, source: 'command' })));
    return inv.reply({ content: `${t(lang, 'setup_panel_title')}\n${lines.join('\n')}` });
  }
  const assignable = await deps.discord.assignableRoles(guildId).catch(() => new Set<string>());
  if (inv.sub === 'office') {
    const office = (inv.str('office') ?? '').trim();
    const roleId = inv.role?.('role');
    if (!office || !roleId) return inv.reply(notice(lang, 'failure', 'setup_office_usage'));
    if (!assignable.has(roleId)) return inv.reply(notice(lang, 'info', 'setup_role_too_high', { role: `<@&${roleId}>` }));
    const r = await addRoleMapping(deps.db, { guildId, kind: office, discordRoleId: roleId, actor: inv.userId });
    if (r.ok) return inv.reply(notice(lang, 'success', 'setup_office_saved', { office: esc(office), role: `<@&${roleId}>` }));
    const said = OFFICE_REFUSALS[r.code];   // the codes an administrator can act on, in words; the rest keep the code
    return inv.reply({ content: said ? t(lang, said, { office: esc(office) }) : t(lang, 'setup_office_failed', { code: r.code }) });
  }
  // status: every line says what is set or what is missing, in the order an administrator has to do it.
  const cfg = await getGuildConfig(deps.db, guildId);
  const maps = await listRoleMappings(deps.db, guildId);
  const st = await getApprovalSettings(deps.db, guildId);
  const lines = [
    cfg?.countryId ? t(lang, 'setup_ok_country', { country: esc(cfg.countryId) }) : t(lang, 'setup_missing_country'),
    cfg?.communityType ? t(lang, 'setup_ok_community', { type: cfg.communityType }) : null,
    maps.length ? t(lang, 'setup_ok_roles', { n: maps.length }) : t(lang, 'setup_missing_roles'),
    st?.embassyGeneralRoleId ? t(lang, 'setup_ok_general') : t(lang, 'setup_missing_general'),
    st?.embassyCategoryId ? t(lang, 'setup_ok_category') : t(lang, 'setup_missing_category'),
    cfg?.verificationChannelId ? t(lang, 'setup_ok_verify') : t(lang, 'setup_missing_verify'),
    cfg ? t(lang, 'setup_ok_sync', { state: t(lang, cfg.autoSyncEnabled ? 'setup_sync_on' : 'setup_sync_off'), hours: Math.round(cfg.syncIntervalMinutes / 60) }) : null,
    st ? t(lang, 'setup_ok_approval', { embassy: t(lang, st.embassyApprovalRequired ? 'setup_approval_reviewer' : 'setup_approval_auto'), citizenship: t(lang, st.citizenshipApprovalRequired ? 'setup_approval_reviewer' : 'setup_approval_auto') }) : null,
    t(lang, 'setup_assignable', { n: assignable.size }),
  ].filter((l): l is string => !!l);
  return inv.reply({ content: `${t(lang, 'setup_status_title')}\n${lines.map((l) => `• ${l}`).join('\n')}` });
}

export async function handleCommand(deps: BotDeps, inv: Invocation): Promise<void> {
  const nowMs = (deps.now ?? (() => new Date()))().getTime();
  sweep(nowMs);
  const name = inv.group ?? inv.sub;
  if (name === 'setup') { const setupLang = inv.guildId ? (await getGuildConfig(deps.db, inv.guildId))?.language ?? 'en' : 'en'; return handleSetup(deps, inv, setupLang); }
  if (name === 'help') { const lang = inv.guildId ? (await getGuildConfig(deps.db, inv.guildId))?.language ?? 'en' : 'en'; return inv.reply(helpCard(lang)); }
  if (!inv.guildId) return inv.reply(notice('en', 'info', 'guild_only'));

  await onGuildInstalled(deps.db, inv.guildId, inv.guildName);
  const cfg = (await getGuildConfig(deps.db, inv.guildId))!;
  const lang = cfg.language;
  // Manage Server / Administrator (as computed by Discord for this interaction) OR a trusted bot-administrator role of this server. Enforced server-side, per call.
  const needAdmin = async () => { if (inv.canManageGuild || (!!inv.guildId && (await hasAdminRole(deps.db, inv.guildId, inv.memberRoleIds ?? [])))) return true; await inv.reply(notice(lang, 'failure', 'not_admin')); return false; };

  switch (`${inv.group}/${inv.sub}`) {
    case 'link/link': case 'verify/verify': {   // `/link` is now an alias: it starts verification (a name-only claim is no longer accepted)
      if (onCooldown(deps, inv.userId, 'verify')) return inv.reply(notice(lang, 'warning', 'cooldown'));
      await inv.defer();
      return inv.reply(await openTicket({ deps, guildId: inv.guildId, userId: inv.userId, ...(inv.discordNames ? { discordNames: inv.discordNames } : {}) }, inv.str('username')));
    }
    case 'admin/verify-panel': {          // same implementation as the dashboard's "Publish" button (publishVerificationPanel)
      if (!(await needAdmin())) return;
      await inv.defer();
      const r = await publishVerificationPanel({ db: deps.db, publisher: deps.panelPublisher, ...(deps.now ? { now: deps.now } : {}), ...(deps.log ? { log: deps.log } : {}) }, { guildId: inv.guildId, actorId: inv.userId, source: 'command' });
      const ch = cfg.verificationChannelId ?? '';
      if (r.ok) return inv.reply(notice(lang, 'success', r.action === 'edited' ? 'vt_panel_updated' : 'vt_panel_posted', { ch: r.channelId }));
      if (r.code === 'no_channel') return inv.reply(notice(lang, 'failure', 'vt_no_channel'));
      if (r.code === 'busy') return inv.reply(notice(lang, 'failure', 'vt_panel_busy'));
      if (r.code === 'missing_permissions' && r.missing?.length) return inv.reply(notice(lang, 'info', 'vt_panel_perms', { ch, perms: r.missing.join(', ') }));
      return inv.reply(notice(lang, 'failure', 'vt_panel_failed', { ch }));
    }
    case 'unlink/unlink': {
      const mine = await findLinkForUser(deps.db, inv.guildId, inv.userId);
      const gl = await getGlobalLinkForUser(deps.db, inv.userId);
      if (!mine && !gl) return inv.reply(notice(lang, 'info', 'unlink_self_none'));
      const tk = token(); const nm = gl?.username ?? gl?.playerId ?? mine!.username ?? mine!.playerId;
      putPending(tk, { kind: 'unlink', userId: inv.userId, name: nm, expires: nowMs + TTL_MS }, nowMs);
      return inv.reply({ ...notice(lang, 'warning', 'unlink_confirm', { name: esc(nm) }, { fields: [{ label: label(lang, 'account'), value: `<@${inv.userId}>` }, { label: label(lang, 'player'), value: `**${esc(nm)}**` }, ...(gl ? [{ label: label(lang, 'next'), value: t(lang, 'unlink_global_hint'), inline: false }] : [])] }), buttons: [{ id: `ul:${tk}`, label: t(lang, 'link_confirm_btn'), primary: true }, { id: `lx:${tk}`, label: t(lang, 'link_cancel_btn') }] });
    }
    case 'profile/profile': {
      const target = inv.user('user') ?? inv.userId; const mine = target === inv.userId;
      if (mine) await ensureGuildLink(deps.db, { guildId: inv.guildId, discordUserId: inv.userId });
      const link = await findLinkForUser(deps.db, inv.guildId, target);
      if (!link) return inv.reply({ content: mine ? (await awaitingApprovalNote({ deps, guildId: inv.guildId, userId: inv.userId }, lang)) ?? t(lang, 'profile_not_linked') : t(lang, 'profile_other_not_linked', { user: target }) });
      if (link.status === 'pending') return inv.reply(notice(lang, 'warning', 'profile_pending'));
      if (onCooldown(deps, inv.userId, 'profile')) return inv.reply(notice(lang, 'warning', 'cooldown'));
      await inv.defer({ public: inv.bool('private') !== true });
      const card = await deps.game.playerCard(link.playerId);
      if (card.profile.status === 'not_found') return inv.reply(notice(lang, 'failure', 'profile_player_missing'));   // the link is kept
      if (card.profile.status !== 'ok') return inv.reply(notice(lang, 'info', 'api_down'));
      const ranksEnabled = cfg.modules.ranks;
      const countryName = card.profile.data.countryId && deps.game.countryName ? await deps.game.countryName(card.profile.data.countryId).catch(() => null) : null;
      const embed = buildProfileEmbed({ lang, countryName, profile: card.profile.data, stats: card.stats.status === 'ok' ? card.stats.data : null, ladder: ranksEnabled ? await getLadder(deps.db, inv.guildId) : [], ranksEnabled, mediaBaseUrl: deps.mediaBaseUrl ?? 'https://app.ageofnations.world', now: (deps.now ?? (() => new Date()))(),
        settings: await getProfileCardSettings(deps.db, inv.guildId), message: await getProfileMessage(deps.db, inv.guildId, link.playerId) });
      return inv.reply({ content: '', embed });
    }
    case 'link-status/link-status': {
      await ensureGuildLink(deps.db, { guildId: inv.guildId, discordUserId: inv.userId });
      const l = await findLinkForUser(deps.db, inv.guildId, inv.userId);
      if (!l) return inv.reply({ content: (await awaitingApprovalNote({ deps, guildId: inv.guildId, userId: inv.userId }, lang)) ?? t(lang, 'status_none') });
      const nm = esc(l.username ?? l.playerId);
      return inv.reply({ content: l.status === 'pending' ? t(lang, 'status_pending', { name: nm, id: l.playerId }) : t(lang, 'status_linked', { name: nm, id: l.playerId, sync: l.lastSyncedAt ? `<t:${Math.floor(l.lastSyncedAt.getTime() / 1000)}:R>` : t(lang, 'never') }) });
    }
    case 'sync/me': {
      await ensureGuildLink(deps.db, { guildId: inv.guildId, discordUserId: inv.userId });
      const l = await findLinkForUser(deps.db, inv.guildId, inv.userId);
      if (!l) return inv.reply({ content: (await awaitingApprovalNote({ deps, guildId: inv.guildId, userId: inv.userId }, lang)) ?? t(lang, 'sync_need_link') });
      if (l.status === 'pending') return inv.reply(notice(lang, 'info', 'sync_need_approval'));
      if (onCooldown(deps, inv.userId, 'sync')) return inv.reply(notice(lang, 'warning', 'cooldown'));
      await inv.defer();
      const r = await syncOneUser(syncDeps(deps), inv.guildId, inv.userId);
      if ('error' in r) return inv.reply({ content: r.error === 'BUSY' ? t(lang, 'busy') : t(lang, 'sync_need_link') });
      return inv.reply({ content: '', embed: buildUserSyncEmbed(lang, r, nowOf(deps)), fallback: describeSync(lang, r) });   // embed card; the original sentence is the fallback
    }
    case 'sync/all': {
      if (!(await needAdmin())) return;
      await inv.defer();
      await inv.reply(notice(lang, 'info', 'syncall_started'));
      const res = await syncGuild(syncDeps(deps), { guildId: inv.guildId, kind: 'all', requestedBy: inv.userId });
      if (!res.ok) return inv.reply({ content: res.code === 'ALREADY_RUNNING' ? t(lang, 'syncall_running') : t(lang, 'syncall_notconfigured') });
      const view: GuildSyncView = { status: res.status, counts: res.counts, details: res.details, ...(res.error ? { error: res.error } : {}) };
      const card: Reply = { content: '', embed: buildGuildSyncEmbed(lang, view, nowOf(deps)), fallback: guildSyncFallbackText(lang, view) };
      // The report goes to the channel, not into the ephemeral reply: a big server's sync can outlast the 15 minutes Discord keeps an interaction reply
      // editable, and the whole result was lost when that happened. When the channel cannot be posted in, the admin still gets the report in the reply.
      if (inv.announce) { try { await inv.announce(card); return inv.reply(notice(lang, 'info', 'syncall_result_in_channel')); } catch { /* fall through to the reply */ } }
      return inv.reply(card);
    }
    case 'force/link': {
      if (!(await needAdmin())) return;
      const target = inv.user('user');
      if (!target) return inv.reply(notice(lang, 'info', 'status_none'));
      await inv.defer();
      const res = await deps.game.playerByName(inv.str('player') ?? '');
      const fail = gameFailure(lang, res);
      if (fail || res.status !== 'ok') return inv.reply({ content: fail ?? t(lang, 'api_down') });
      const replace = inv.bool('replace') === true;
      const tk = token();
      putPending(tk, { kind: 'force', adminId: inv.userId, targetUserId: target, playerId: res.data.id, username: res.data.username, reason: inv.str('reason'), replace, expires: nowMs + TTL_MS }, nowMs);
      return inv.reply({ ...notice(lang, 'info', 'force_preview', { user: target, name: res.data.username ?? res.data.id, id: res.data.id, replace: replace ? t(lang, 'force_replace_note') : '' }), buttons:  [{ id: `fl:${tk}`, label: t(lang, 'force_btn'), primary: true }, { id: `lx:${tk}`, label: t(lang, 'link_cancel_btn') }] });
    }
    case 'admin/pending': {
      if (!(await needAdmin())) return;
      const rows = await listPendingLinks(deps.db, inv.guildId);
      if (!rows.length) return inv.reply(notice(lang, 'warning', 'pending_none'));
      return inv.reply({ content: [t(lang, 'pending_header'), ...rows.map((p) => `<@${p.discordUserId}> → **${p.username ?? p.playerId}** (\`${p.playerId}\`)${p.conflict ? ' ⚠️' : ''}`)].join('\n') });
    }
    case 'admin/approve': case 'admin/reject': {
      if (!(await needAdmin())) return;
      const target = inv.user('user');
      const row = target ? (await listPendingLinks(deps.db, inv.guildId, 200)).find((p) => p.discordUserId === target) : undefined;
      if (!target || !row) return inv.reply(notice(lang, 'failure', 'review_not_found'));
      const link = await findLinkForUser(deps.db, inv.guildId, target);
      if (!link) return inv.reply(notice(lang, 'failure', 'review_not_found'));
      const approve = inv.sub === 'approve';
      const out = await reviewLink(deps.db, { guildId: inv.guildId, linkId: link.id, reviewerId: inv.userId, approve, ...(inv.str('reason') ? { reason: inv.str('reason')! } : {}) });
      if (!out.ok) return inv.reply({ content: out.code === 'PLAYER_ALREADY_LINKED' ? t(lang, 'review_player_linked') : out.code === 'USER_ALREADY_LINKED' ? t(lang, 'review_user_linked') : t(lang, 'review_not_found') });
      return inv.reply(notice(lang, approve ? 'success' : 'info', approve ? 'approve_done' : 'reject_done'));
    }
    case 'admin/unlink': {
      if (!(await needAdmin())) return;
      const target = inv.user('user');
      const removed = target ? await unlinkWithRoles(deps.db, { guildId: inv.guildId, actorId: inv.userId, discordUserId: target }) : [];
      if (target && removed.length) await removeGrantedRoles(deps, inv.guildId, target, removed.flatMap((r) => r.managedRoleIds));
      return inv.reply(notice(lang, removed.length ? 'success' : 'info', removed.length ? 'unlink_done' : 'unlink_none'));
    }
    case 'admin/diagnostics': {
      if (!(await needAdmin())) return;
      const [maps, ladder, links, pend] = await Promise.all([listRoleMappings(deps.db, inv.guildId), getLadder(deps.db, inv.guildId), listActiveLinks(deps.db, inv.guildId), listPendingLinks(deps.db, inv.guildId, 1000)]);
      const s = deps.httpStats?.();
      const mods = Object.entries(cfg.modules).filter(([, v]) => v).map(([k]) => k).join(', ') || '—';
      return inv.reply(notice(lang, 'info', 'diag', {
        guild: cfg.name || inv.guildName, country: cfg.countryId ?? t(lang, 'not_configured_hint'), modules: mods,
        mappings: maps.length, ranks: ladder.filter((r) => r.discordRoleId).length, links: links.length, pending: pend.length,
        sent: s?.requestsSent ?? 0, hits: s?.cacheHits ?? 0, rl: s?.rateLimited ?? 0, auto: cfg.autoSyncEnabled ? `${cfg.syncIntervalMinutes / 60} h` : 'off',
      }));
    }
    default:
      return inv.reply(helpCard(lang));
  }
}

export async function handleModal(deps: BotDeps, inv: ModalInvocation): Promise<void> {
  if (inv.customId !== 'vm:open' || !inv.guildId) return;
  await inv.deferReply?.();
  await inv.reply(await openTicket({ deps, guildId: inv.guildId, userId: inv.userId, ...(inv.discordNames ? { discordNames: inv.discordNames } : {}) }, inv.field('username')));
}

async function handleVerificationButton(deps: BotDeps, inv: ButtonInvocation, kind: string, id: string | undefined, lang: Lang): Promise<void> {
  if (!inv.guildId) return inv.update(notice(lang, 'info', 'guild_only'));
  const ctx = { deps, guildId: inv.guildId, userId: inv.userId, ...(inv.discordNames ? { discordNames: inv.discordNames } : {}) };
  if (kind === 'vt') {                                                  // the public panel button: never edit the panel itself
    const known = (await getGlobalLinkForUser(deps.db, inv.userId)) ?? (await getPendingAttemptForUser(deps.db, inv.userId, (deps.now ?? (() => new Date()))()));
    if (!known && inv.showModal) return inv.showModal({ id: 'vm:open', title: t(lang, 'vt_modal_title'), fieldId: 'username', label: t(lang, 'vt_modal_label'), maxLength: 40 });
    await inv.deferReply?.();
    return (inv.reply ?? inv.update)(await openTicket(ctx, undefined));
  }
  await inv.deferUpdate?.();
  if (!id) return inv.update(notice(lang, 'info', 'vt_gone'));
  return inv.update(kind === 'vc' ? await checkTicket(ctx, id) : kind === 'vn' ? await newCode(ctx, id) : kind === 'vr' ? await replaceTicket(ctx, id) : await closeTicket(ctx, id));
}

export async function handleButton(deps: BotDeps, inv: ButtonInvocation): Promise<void> {
  const nowMs = (deps.now ?? (() => new Date()))().getTime();
  sweep(nowMs);
  const [kind, tk] = inv.customId.split(':');
  const lang: Lang = inv.guildId ? (await getGuildConfig(deps.db, inv.guildId))?.language ?? 'en' : 'en';
  if (kind === 'vt' || kind === 'vc' || kind === 'vn' || kind === 'vx' || kind === 'vr') return handleVerificationButton(deps, inv, kind, tk, lang);
  if (inv.customId === EMBASSY_OPEN_BUTTON) return handleEmbassyOpen(deps, inv, lang);          // the embassy panel's button: opens the member's embassy ticket (identity re-read from the interaction)
  if (kind === 'em') return handleLegacyEmbassyButton(inv, lang);                                  // the retired /embassy command's button: answered, never acted on
  if (kind === 'ap') return handleApplicationButton(deps, inv, lang);          // approve / reject on a review message (authorization is re-checked inside)
  const p = tk ? pending.get(tk) : undefined;
  if (!inv.guildId || !p || p.expires < nowMs) return inv.update(notice(lang, 'failure', 'link_expired'));

  const owner = p.kind === 'force' ? p.adminId : p.userId;
  if (owner !== inv.userId) return inv.update(notice(lang, 'failure', 'link_not_yours')); // button pressed by someone else
  if (kind === 'lx') { pending.delete(tk!); return inv.update({ content: '✖' }); }

  if (kind === 'lc' && p.kind === 'link') {
    pending.delete(tk!);
    const cfg = await getGuildConfig(deps.db, inv.guildId);
    const direct = cfg ? !cfg.requireStaffApproval : false;
    const nm = p.username ?? p.playerId;
    const v = await (deps.verifier ?? nameOnlyVerifier).verify({ guildId: inv.guildId, discordUserId: p.userId, playerId: p.playerId, username: p.username });
    if (!v.ok) return inv.update(notice(lang, 'failure', 'link_verify_failed', { reason: v.reason }));
    const r = await claimLink(deps.db, { guildId: inv.guildId, discordUserId: p.userId, playerId: p.playerId, username: p.username, direct });
    if (!r.ok) return inv.update(notice(lang, 'failure', r.code === 'ALREADY_LINKED_SELF' ? 'link_already_self' : r.code === 'PLAYER_ALREADY_LINKED' ? 'link_player_taken' : 'link_dup_pending'));
    if (!r.direct) return inv.update(notice(lang, r.conflict ? 'warning' : 'success', r.conflict ? 'link_pending_conflict' : 'link_pending', { name: esc(nm) }));
    // Direct link: active immediately. Refresh the member's roles right away (best effort; failures never undo the link).
    let note = t(lang, 'link_sync_later'); let card: Reply['embed'];
    try {
      const s = await syncOneUser(syncDeps(deps), inv.guildId, p.userId);
      if (!('error' in s) && (s.outcome === 'updated' || s.outcome === 'unchanged' || s.outcome === 'partial')) { note = `${t(lang, 'link_synced_note')} ${describeSync(lang, s)}`; card = buildUserSyncEmbed(lang, s, nowOf(deps)); }
    } catch { /* keep the "later" note */ }
    const head = t(lang, 'link_direct_done', { name: esc(nm), id: p.playerId });
    return inv.update(card ? { content: head, embed: card, fallback: `${head}\n${note}` } : { content: `${head}\n${note}` });
  }
  if (kind === 'ul' && p.kind === 'unlink') {
    pending.delete(tk!);
    const global = await unlinkGlobalSelf(deps.db, { discordUserId: p.userId, guildId: inv.guildId });      // ends the link in EVERY server (audited per server)
    if (global) { let n = 0; for (const g of global.guilds) n += await removeGrantedRoles(deps, g.guildId, p.userId, g.managedRoleIds); return inv.update(notice(lang, 'success', 'unlink_self_done', { n })); }
    const removed = await unlinkWithRoles(deps.db, { guildId: inv.guildId, actorId: p.userId, discordUserId: p.userId, action: 'link.unlinked_self' });   // legacy pending claim only
    if (!removed.length) return inv.update(notice(lang, 'info', 'unlink_self_none'));
    const n = await removeGrantedRoles(deps, inv.guildId, p.userId, removed.flatMap((x) => x.managedRoleIds));
    return inv.update(notice(lang, 'success', 'unlink_self_done', { n }));
  }
  if (kind === 'fl' && p.kind === 'force') {
    if (!inv.canManageGuild && !(!!inv.guildId && (await hasAdminRole(deps.db, inv.guildId, inv.memberRoleIds ?? [])))) return inv.update(notice(lang, 'failure', 'not_admin')); // re-checked at click time
    pending.delete(tk!);
    const r = await forceLink(deps.db, { guildId: inv.guildId, adminId: p.adminId, discordUserId: p.targetUserId, playerId: p.playerId, username: p.username, replace: p.replace, ...(p.reason ? { reason: p.reason } : {}) });
    if (!r.ok) return inv.update(notice(lang, 'failure', r.code === 'GLOBAL_CONFLICT' ? 'vt_player_taken' : 'force_conflict'));
    for (const d of r.displaced) for (const g of d.guilds) await removeGrantedRoles(deps, g.guildId, d.discordUserId, g.managedRoleIds);
    return inv.update(notice(lang, 'success', 'force_done', { user: p.targetUserId, name: p.username ?? p.playerId }));
  }
  return inv.update(notice(lang, 'failure', 'link_expired'));
}

export type { MsgKey };

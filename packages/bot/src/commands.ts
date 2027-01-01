import { PermissionFlagsBits, SlashCommandBuilder, type RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';

/** NOTE: Arabic is not a supported Discord command-localisation locale, so command descriptions are English; all replies follow the server language.
 * Discord has no "/sync all" style spaces: these are command + subcommand pairs, which render the same way. */
export function buildCommands(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const link = new SlashCommandBuilder().setName('link').setDescription('Link your Age of Nations account (starts verification)').setDMPermission(false)
    .addStringOption((o) => o.setName('username').setDescription('Your Age of Nations username').setRequired(true).setMaxLength(40));
  const verify = new SlashCommandBuilder().setName('verify').setDescription('Verify and link your Age of Nations account').setDMPermission(false)
    .addStringOption((o) => o.setName('username').setDescription('Your Age of Nations username').setRequired(true).setMaxLength(40));
  const unlink = new SlashCommandBuilder().setName('unlink').setDescription('Remove the link to your game account').setDMPermission(false);
  const linkStatus = new SlashCommandBuilder().setName('link-status').setDescription('Show your link status').setDMPermission(false);
  const profile = new SlashCommandBuilder().setName('profile').setDescription('Show an Age of Nations player card').setDMPermission(false)
    .addUserOption((o) => o.setName('user').setDescription('A linked member (default: you)'))
    .addBooleanOption((o) => o.setName('private').setDescription('Only show it to me'));
  const sync = new SlashCommandBuilder().setName('sync').setDescription('Synchronize roles').setDMPermission(false)
    .addSubcommand((s) => s.setName('me').setDescription('Refresh your own roles'))
    .addSubcommand((s) => s.setName('all').setDescription('Moderators: synchronize every linked member'));
  // default_member_permissions only HIDES these in the UI; handlers re-check permissions on every call.
  const force = new SlashCommandBuilder().setName('force').setDescription('Moderator tools').setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('link').setDescription('Link a member to a game account')
      .addUserOption((o) => o.setName('user').setDescription('Discord member').setRequired(true))
      .addStringOption((o) => o.setName('player').setDescription('Age of Nations username').setRequired(true).setMaxLength(40))
      .addStringOption((o) => o.setName('reason').setDescription('Reason (audit log)').setMaxLength(200))
      .addBooleanOption((o) => o.setName('replace').setDescription('Replace an existing link')));
  const admin = new SlashCommandBuilder().setName('admin').setDescription('Moderator tools').setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('pending').setDescription('List pending link requests'))
    .addSubcommand((s) => s.setName('approve').setDescription('Approve a link request').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption((o) => o.setName('reason').setDescription('Note').setMaxLength(200)))
    .addSubcommand((s) => s.setName('reject').setDescription('Reject a link request').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption((o) => o.setName('reason').setDescription('Note').setMaxLength(200)))
    .addSubcommand((s) => s.setName('unlink').setDescription('Remove a member\'s link').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand((s) => s.setName('verify-panel').setDescription('Post the verification ticket panel in the configured channel'))
    .addSubcommand((s) => s.setName('diagnostics').setDescription('Show bot status for this server'));
  const setup = new SlashCommandBuilder().setName('setup').setDescription('Set this server up from inside Discord').setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('What is still missing before the bot can work here'))
    .addSubcommand((s) => s.setName('country').setDescription('Set the country this server plays for')
      .addStringOption((o) => o.setName('country').setDescription('Country id as the game writes it, e.g. eg').setRequired(true).setMaxLength(40)))
    .addSubcommand((s) => s.setName('general-role').setDescription('The role every ambassador gets')
      .addRoleOption((o) => o.setName('role').setDescription('The general Ambassador role').setRequired(true)))
    .addSubcommand((s) => s.setName('category').setDescription('The category embassy channels are created in')
      .addChannelOption((o) => o.setName('category').setDescription('A category').setRequired(true)))
    .addSubcommand((s) => s.setName('verification-channel').setDescription('Where the verification panel is posted')
      .addChannelOption((o) => o.setName('channel').setDescription('The channel for the verification panel').setRequired(true)))
    .addSubcommand((s) => s.setName('approval').setDescription('Whether embassy and citizenship applications wait for a reviewer')
      .addStringOption((o) => o.setName('kind').setDescription('Which applications').setRequired(true)
        .addChoices({ name: 'embassy', value: 'embassy' }, { name: 'citizenship', value: 'citizenship' }))
      .addStringOption((o) => o.setName('state').setDescription('Wait for a reviewer, or let them in automatically').setRequired(true)
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })))
    .addSubcommand((s) => s.setName('panel').setDescription('Post or refresh the panels members use')
      .addStringOption((o) => o.setName('panel').setDescription('Which panel (default: both)')
        .addChoices({ name: 'verification', value: 'verification' }, { name: 'embassy', value: 'embassy' }, { name: 'both', value: 'both' })))
    .addSubcommand((s) => s.setName('language').setDescription('The language the bot answers in')
      .addStringOption((o) => o.setName('language').setDescription('Server language').setRequired(true)
        .addChoices({ name: 'English', value: 'en' }, { name: 'العربية', value: 'ar' })))
    .addSubcommand((s) => s.setName('community').setDescription('What kind of server this is')
      .addStringOption((o) => o.setName('type').setDescription('The kind of community').setRequired(true)
        .addChoices({ name: 'country', value: 'country' }, { name: 'party', value: 'party' }, { name: 'military unit', value: 'military_unit' }, { name: 'alliance', value: 'alliance' })))
    .addSubcommand((s) => s.setName('game-id').setDescription('The party / unit / alliance this server plays for')
      .addStringOption((o) => o.setName('kind').setDescription('Which one').setRequired(true)
        .addChoices({ name: 'party', value: 'party' }, { name: 'unit', value: 'unit' }, { name: 'alliance', value: 'alliance' }))
      .addStringOption((o) => o.setName('id').setDescription('The id as the game writes it').setRequired(true).setMaxLength(60)))
    .addSubcommand((s) => s.setName('unverified-role').setDescription('The role a member keeps until they verify')
      .addRoleOption((o) => o.setName('role').setDescription('The role to remove after verification'))
      .addStringOption((o) => o.setName('state').setDescription('On, or off to stop using one')
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })))
    .addSubcommand((s) => s.setName('log-channel').setDescription('Where verification events are logged for staff')
      .addChannelOption((o) => o.setName('channel').setDescription('The staff log channel'))
      .addStringOption((o) => o.setName('state').setDescription('Off to stop logging')
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })))
    .addSubcommand((s) => s.setName('role-log').setDescription('Where role changes are logged for staff')
      .addChannelOption((o) => o.setName('channel').setDescription('The staff log channel'))
      .addStringOption((o) => o.setName('state').setDescription('Off to stop logging')
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })))
    .addSubcommand((s) => s.setName('sync').setDescription('Automatic role synchronization')
      .addStringOption((o) => o.setName('state').setDescription('On or off')
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }))
      .addStringOption((o) => o.setName('every').setDescription('Hours between runs')
        .addChoices({ name: '3 hours', value: '3' }, { name: '6 hours', value: '6' }, { name: '12 hours', value: '12' }, { name: '24 hours', value: '24' })))
    .addSubcommand((s) => s.setName('admin-role').setDescription('Roles that may administer this bot')
      .addStringOption((o) => o.setName('action').setDescription('Add or remove (omit to list)')
        .addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }))
      .addRoleOption((o) => o.setName('role').setDescription('The role')))
    .addSubcommand((s) => s.setName('roles').setDescription('List the positions mapped to Discord roles here'))
    .addSubcommand((s) => s.setName('unmap').setDescription('Remove a position to role mapping')
      .addStringOption((o) => o.setName('office').setDescription('The kind `/setup roles` lists, e.g. president').setRequired(true).setMaxLength(60)))
    .addSubcommand((s) => s.setName('office').setDescription('Map a government office to a Discord role')
      .addStringOption((o) => o.setName('office').setDescription('Office code, e.g. president, vicePresident, ministerForeignAffairs').setRequired(true).setMaxLength(60))
      .addRoleOption((o) => o.setName('role').setDescription('The Discord role for that office').setRequired(true)));
  const help = new SlashCommandBuilder().setName('help').setDescription('How to use this bot');
  return [link, verify, unlink, linkStatus, profile, sync, force, admin, setup, help].map((c) => c.toJSON());
}

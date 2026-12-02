export const BOT_COMMANDS = [
  { name: 'player', description: 'Player lookup and profiles / البحث عن اللاعبين والملفات', options: [
    { type: 1, name: 'search', description: 'Find a WarEra player / ابحث عن لاعب', options: [{ type: 3, name: 'query', description: 'Username or player ID / الاسم أو المعرف', required: true, max_length: 80 }] },
    { type: 1, name: 'profile', description: 'Show a player profile / اعرض ملف لاعب', options: [{ type: 3, name: 'player_id', description: 'WarEra player ID / معرف اللاعب', required: true, max_length: 32 }] },
  ] },
  { name: 'country', description: 'Show a WarEra country / اعرض معلومات الدولة', options: [{ type: 1, name: 'info', description: 'Country details / تفاصيل الدولة', options: [{ type: 3, name: 'country_id', description: 'WarEra country ID / معرف الدولة', required: true, max_length: 32 }] }] },
  { name: 'party', description: 'Show WarEra party information / اعرض معلومات الحزب', options: [{ type: 1, name: 'info', description: 'Party details / تفاصيل الحزب', options: [{ type: 3, name: 'party_id', description: 'WarEra party ID / معرف الحزب', required: true, max_length: 32 }] }] },
  { name: 'unit', description: 'Show WarEra military unit information / اعرض معلومات الوحدة العسكرية', options: [{ type: 1, name: 'info', description: 'Unit details / تفاصيل الوحدة', options: [{ type: 3, name: 'mu_id', description: 'WarEra MU ID / معرف الوحدة', required: true, max_length: 32 }] }] },
  { name: 'government', description: 'Show country government data / اعرض بيانات الحكومة', options: [{ type: 1, name: 'info', description: 'Government details / تفاصيل الحكومة', options: [{ type: 3, name: 'country_id', description: 'WarEra country ID / معرف الدولة', required: true, max_length: 32 }] }] },
  { name: 'server', description: 'Configure this Discord server / إعدادات السيرفر', default_member_permissions: '32', options: [
    { type: 1, name: 'language', description: 'Set bot language / حدد لغة البوت', options: [{ type: 3, name: 'value', description: 'Language / اللغة', required: true, choices: [{ name: 'English', value: 'en' }, { name: 'العربية', value: 'ar' }] }] },
    { type: 1, name: 'community', description: 'Select the game entity / اختر كيان اللعبة', options: [
      { type: 3, name: 'type', description: 'Community type / نوع المجتمع', required: true, choices: [{ name: 'Country / دولة', value: 'country' }, { name: 'Party / حزب', value: 'party' }, { name: 'Military Unit / وحدة عسكرية', value: 'military_unit' }] },
      { type: 3, name: 'entity_id', description: 'WarEra entity ID / معرف الكيان', required: true, max_length: 32 },
    ] },
  ] },
  { name: 'role-map', description: 'Configure managed role mappings / إعداد ربط الرولات', default_member_permissions: '32', options: [
    { type: 1, name: 'set', description: 'Map a role / اربط رولًا', options: [
      { type: 3, name: 'kind', description: 'Role qualification / نوع الاستحقاق', required: true, choices: [
        { name: 'Citizen / مواطن', value: 'citizen' }, { name: 'President / رئيس', value: 'president' }, { name: 'Vice President / نائب الرئيس', value: 'vice_president' }, { name: 'Congress Member / عضو كونجرس', value: 'congress_member' },
        { name: 'Party Member / عضو حزب', value: 'party_member' }, { name: 'Party President / رئيس حزب', value: 'party_president' }, { name: 'Party Council / مجلس حزب', value: 'party_council' }, { name: 'Party Treasurer / أمين حزب', value: 'party_treasurer' },
        { name: 'Unit Member / عضو وحدة', value: 'unit_member' }, { name: 'Unit Leader / قائد وحدة', value: 'unit_leader' }, { name: 'Unit Owner / مالك وحدة', value: 'unit_owner' },
      ] },
      { type: 8, name: 'role', description: 'Discord role / رول Discord', required: true },
      { type: 3, name: 'entity_id', description: 'Party or unit ID (country servers) / معرف الحزب أو الوحدة', required: false, max_length: 32 },
    ] },
    { type: 1, name: 'remove', description: 'Remove a mapping / احذف ربطًا', options: [{ type: 3, name: 'kind', description: 'Role qualification / نوع الاستحقاق', required: true, choices: [
      { name: 'Citizen / مواطن', value: 'citizen' }, { name: 'President / رئيس', value: 'president' }, { name: 'Vice President / نائب الرئيس', value: 'vice_president' }, { name: 'Congress Member / عضو كونجرس', value: 'congress_member' },
      { name: 'Party Member / عضو حزب', value: 'party_member' }, { name: 'Party President / رئيس حزب', value: 'party_president' }, { name: 'Party Council / مجلس حزب', value: 'party_council' }, { name: 'Party Treasurer / أمين حزب', value: 'party_treasurer' },
      { name: 'Unit Member / عضو وحدة', value: 'unit_member' }, { name: 'Unit Leader / قائد وحدة', value: 'unit_leader' }, { name: 'Unit Owner / مالك وحدة', value: 'unit_owner' },
    ] }, { type: 3, name: 'entity_id', description: 'Party or unit ID (country servers) / معرف الحزب أو الوحدة', required: false, max_length: 32 }] },
    { type: 1, name: 'list', description: 'List saved mappings / اعرض الروابط المحفوظة' },
  ] },
] as const;

export interface DiscordOption { type?: number; name: string; value?: string; options?: DiscordOption[] }
export interface DiscordInteraction {
  id: string; application_id: string; type: number; token: string; guild_id?: string;
  member?: { permissions?: string; user?: { id?: string } }; user?: { id?: string };
  data?: { name?: string; options?: DiscordOption[]; resolved?: { roles?: Record<string, { id: string; managed?: boolean; permissions?: string; position?: number }> } };
}
export function findOption(options: readonly DiscordOption[] = [], name: string): string | undefined {
  for (const option of options) { if (option.name === name && typeof option.value === 'string') return option.value; const nested = findOption(option.options, name); if (nested !== undefined) return nested; }
  return undefined;
}

export type BotLocale = 'en' | 'ar';
type Messages = {
  unknown: string; notFound: string; error: string; noGuild: string; denied: string; languageSaved: string;
  communitySaved: string; mappingSaved: string; mappingRemoved: string; mappingInvalid: string; mappings(title: string, lines: string[]): string;
  profile(name: string, id: string, lines: string[]): string; search(rows: string[]): string;
  country(name: string, id: string, code: string): string;
  party(name: string, id: string, country: string, leader: string, members: string): string;
  unit(name: string, id: string, country: string, owner: string, commanders: string, managers: string, members: string): string;
  government(id: string, president: string, vicePresident: string, congress: string, ministers: string): string;
};
const messages: Record<BotLocale, Messages> = {
  en: {
    unknown: 'The WarEra API did not provide enough reliable data for this request.', notFound: 'No matching WarEra record was found.',
    error: 'WarEra data is temporarily unavailable. Please try again later.', noGuild: 'This command is available inside a Discord server.', communitySaved: 'Community selection saved.', mappingSaved: 'Role mapping saved for future synchronization.', mappingRemoved: 'Role mapping removed.', mappingInvalid: 'That mapping is not valid for this community or the role cannot be managed safely.', mappings: (title, lines) => lines.length ? `**${title}**\n${lines.join('\n')}` : 'No role mappings are configured.',
    denied: 'You need Manage Server permission to change this setting.', languageSaved: 'Server language saved.',
    profile: (name, id, lines) => `**${name}** · ${id}\n${lines.join('\n')}`,
    search: rows => rows.length ? `**Matches**\n${rows.join('\n')}` : 'No player matches were returned.',
    country: (name, id, code) => `**${name}** · ${id}\nCode: ${code}`,
    party: (name, id, country, leader, members) => `**${name}** · ${id}\nCountry: ${country}\nLeader: ${leader}\nListed members: ${members}`,
    unit: (name, id, country, owner, commanders, managers, members) => `**${name}** · ${id}\nCountry: ${country}\nOwner: ${owner}\nCommanders: ${commanders}\nManagers: ${managers}\nListed members: ${members}`,
    government: (id, president, vice, congress, ministers) => `**Government · ${id}**\nPresident: ${president}\nVice President: ${vice}\nCongress IDs: ${congress}\nMinisters (machine titles): ${ministers}`,
  },
  ar: {
    unknown: 'بيانات WarEra المتاحة غير كافية للإجابة بثقة.', notFound: 'لم يتم العثور على سجل مطابق في WarEra.',
    error: 'بيانات WarEra غير متاحة مؤقتًا. حاول مرة أخرى لاحقًا.', noGuild: 'هذا الأمر متاح داخل سيرفر Discord فقط.', communitySaved: 'تم حفظ إعداد المجتمع.', mappingSaved: 'تم حفظ ربط الرول للمزامنة المستقبلية.', mappingRemoved: 'تم حذف ربط الرول.', mappingInvalid: 'هذا الربط غير مناسب للمجتمع أو لا يمكن إدارة الرول بأمان.', mappings: (title, lines) => lines.length ? `**${title}**\n${lines.join('\n')}` : 'لا توجد روابط رولات محفوظة.',
    denied: 'تحتاج إلى صلاحية إدارة السيرفر لتغيير هذا الإعداد.', languageSaved: 'تم حفظ لغة السيرفر.',
    profile: (name, id, lines) => `**${name}** · ${id}\n${lines.join('\n')}`,
    search: rows => rows.length ? `**النتائج**\n${rows.join('\n')}` : 'لم يتم العثور على لاعبين.',
    country: (name, id, code) => `**${name}** · ${id}\nالرمز: ${code}`,
    party: (name, id, country, leader, members) => `**${name}** · ${id}\nالدولة: ${country}\nالقائد: ${leader}\nالأعضاء المدرجون: ${members}`,
    unit: (name, id, country, owner, commanders, managers, members) => `**${name}** · ${id}\nالدولة: ${country}\nالمالك: ${owner}\nالقادة: ${commanders}\nالمديرون: ${managers}\nالأعضاء المدرجون: ${members}`,
    government: (id, president, vice, congress, ministers) => `**الحكومة · ${id}**\nالرئيس: ${president}\nنائب الرئيس: ${vice}\nمعرفات الكونجرس: ${congress}\nالوزراء (العناوين الأصلية): ${ministers}`,
  },
};
export function botMessages(locale: BotLocale): Messages { return messages[locale]; }
export function localeFromUnknown(value: unknown): BotLocale { return value === 'ar' ? 'ar' : 'en'; }

# WarEra Role Bot

بوت Discord مستقل لمجتمعات WarEra، ينقل وظائف AoN حيث تدعمها بيانات WarEra المثبتة. يحتوي على Discord Gateway حقيقي (single shard) وأوامر قراءة متصلة بـ WarEra API والتخزين المستقل.

## المتطلبات والإعداد

Node.js 22 أو أحدث (WebSocket مدمج)، PostgreSQL، وتطبيق Discord Bot. شغّل `npm ci`، انسخ `.env.example` إلى `.env` واضبطه محليًا. لا ترفع `.env` أو المفاتيح. عيّن `DISCORD_APPLICATION_ID` و`DISCORD_BOT_TOKEN`، وأضف البوت بنطاقي `bot` و`applications.commands`. مفتاح WarEra يبقى server-side.

شغّل `npm run migrate` على قاعدة WarEra ثم `npm run start:bot`. للوحة: `npm run start:web`.

التحقق: `npm run typecheck`, `npm test`, `npm run build`.

## أوامر Discord

- `/player search query`: يبحث عبر `search.searchAnything` ثم يجلب ويحفظ ملفات حتى خمسة IDs مرجعة.
- `/player profile player_id`: يعرض ملفًا مختصرًا ويحفظ normalized والحقول الخام المنتقاة.
- `/country info country_id`, `/party info party_id`, `/unit info mu_id`, `/government info country_id`: تقرأ من WarEra وتحفظ snapshots. بيانات الحكومة تُعرض بالعناوين الأصلية؛ مالك MU منفصل عن القادة والمديرين.
- `/server language value`: locale لكل Guild.
- `/server community type entity_id`: يتحقق من الكيان عبر API ويحفظ نوع المجتمع ونطاقه.
- `/role-map set kind role [entity_id]`, `/role-map list`, `/role-map remove`: يحفظ mappings لكل Guild. فحص Discord يمنع `@everyone` والرولات المُدارة والرولات ذات الصلاحيات الإدارية أو التي تقع فوق/عند أعلى رول للبوت.

تغييرات إعداد السيرفر وrole mappings تتطلب Manage Server أو Administrator وتُسجل في audit. إعداد role mapping لا يعني تشغيل مزامنة؛ لا توجد حاليًا أي Discord role writes. الردود مؤجلة أولًا ثم تُحدّث، والنص عربي/إنجليزي حسب لغة السيرفر.

راجع `ARCHITECTURE.md`, `FEATURE_PARITY_MATRIX.md`, `DECISIONS.md`, `WARERA_API_REFERENCE.md`, و`WARERA_WORK_LOG.md`. ميزات build/rank/alliance/company-verification مؤجلة للدليل أو القرار الناقص.

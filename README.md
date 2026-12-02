# WarEra Role Bot

مشروع مستقل لبوت Discord لإدارة العضويات والرولات اعتمادًا على WarEra. الهدف نقل الوظائف الفعلية من AoN مع استخدام بيانات WarEra المثبتة فقط. لا توجد حاليًا خدمة Discord bot عاملة أو مزامنة تكتب الرولات.

## التشغيل المحلي

المتطلبات: Node.js متوافق مع TypeScript 5.6 وPostgreSQL (أو PGlite في الاختبارات). ثبّت الاعتماديات بـ `npm ci`، انسخ `.env.example` إلى `.env` واملأ القيم محليًا. لا تضع المفاتيح في المستودع.

- `npm run typecheck` — فحص TypeScript.
- `npm test` — الاختبارات.
- `npm run build` — بناء TypeScript.
- `npm run migrate` — تطبيق migrations على `DATABASE_URL`.
- `npm run start:web` — تشغيل dashboard API.

المتغيرات الأساسية موضحة في `.env.example`: `DATABASE_URL`, `WARERA_API_BASE_URL`, `WARERA_API_KEY`, `APP_BASE_URL`, `SESSION_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_OAUTH_REDIRECT_URI`, `DATABASE_SSL`, `PORT`. يتطلب تشغيل الويب إعداد OAuth وقاعدة بيانات؛ لا يوجد إعداد Bot gateway بعد.

## أين الحالة الحالية؟

اقرأ `WARERA_WORK_LOG.md` أولًا، ثم `ARCHITECTURE.md` و`FEATURE_PARITY_MATRIX.md`. مصادر API التفصيلية في `WARERA_API_REFERENCE.md` وملفات `WARERA_API_*`. النتائج الخام المحفوظة في `api-smoke-results/` دليل مهم ولا تحذفها.

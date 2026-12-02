# Architecture

## الوضع الحالي

المشروع تطبيق TypeScript مستقل (ESM/NodeNext)، قاعدة PostgreSQL مستقلة، وFastify dashboard backend. لا توجد حزم أو استيرادات من AoN؛ مرجع AoN هو ملف ZIP للقراءة فقط.

## تدفق البيانات الموجود

`WarEra tRPC GET → src/api (allowlisted inputs, shared limiter, cursor pagination) → Zod validation → src/domain (field evidence + normalization) → src/db (Postgres snapshots/upserts) → src/domain/qualifications → src/core/role-plan (pure tri-state plan)`.

Dashboard حاليًا OAuth/session/CSRF/Guild authorization وlocale فقط: `src/web`. Role plan لا يستدعي Discord ولا ينفذ كتابة. لا توجد حاليا خدمة Bot أو scheduler أو qualification adapter يربط snapshots بكل إعدادات guild.

## المجلدات

- `src/api`: WarEra HTTP client، schemas، rate limiter، pagination وقراءة player/organization procedures.
- `src/domain`: normalized player/org models، مصدر كل حقل وحالة present/null/missing/invalid، qualification tri-state.
- `src/db`: runner وSQL migrations وrepositories لملفات اللاعب ولقطات المنظمات.
- `src/core`: تخطيط role changes النقي؛ لا Discord effects.
- `src/web`: Fastify OAuth، sessions، guild access، CSRF وواجهة تأسيسية.
- `test`: unit/contract/storage tests وfixtures.
- `scripts`: smoke test للقراءة فقط.
- `api-smoke-results`: raw evidence محفوظ؛ لا يحذف ضمن التنظيف.

## AoN كمرجع

AoN ZIP مقسم إلى `core`, `aon-client`, `db`, `sync`, `bot`, `web`. ينفذ أوامر Discord وverification وrole mapping/reconciliation وscheduler وdashboard. أنماط pure core، typed API adapter، transactional repositories، conservative sync وports مفيدة؛ `aon-client` ومخططات اللعبة وقواعد builds/ranks/government خاصة بـ AoN ولا تنسخ إلى WarEra.

## حد الأمان الحالي

`unknown` لا يضيف ولا يزيل role في role planner. `not_qualifies` لا يصبح إزالة آمنة إلا حين يقدّم adapter دليلًا سلبيًا موثوقًا ومكتملًا. لا توجد Discord role writes في المشروع الحالي.

# دليل هوية WarEra — مرجع تنفيذي

مأخوذ من CSS موقع warera.io (EN/AR) وCSS تطبيق app.warera.io وصور حسابك داخل اللعبة، بتاريخ 24 ديسمبر 2026.
هذا ملف مرجعي فقط، ولا يغيّر أي تصميم في المستودع.

## 1. الأرضية والسطوح
| الاستخدام | القيمة |
|---|---|
| الخلفية الأساسية | `#0D1416` |
| أغمق (حواف وظلال) | `#090E0F` |
| سطح مرتفع / كروت | `#131C1E` |
| سطح ثانٍ / بانلات | `#172225` |
| بداية تدرّج البانل | `#293D41` |
| فاصل شعري | `rgba(255,255,255,.07)` |
| خلفية الصفحة | `linear-gradient(45deg, #050607, #0D1416)` |

## 2. النصوص
| الدور | القيمة |
|---|---|
| نص أساسي | `#B5CBCF` |
| نص ثانوي | `#7AA1A9` |
| نص خافت / ليبلات | `#4A6D74` |
| نص ساطع | `#CEDCDF` |
| رابط | `#76A4FF` |

## 3. الأحمر والأزرق والأخضر
- أحمر: `#943437` → `#602223` (تدرّج 45°)، أعمق `#2D1010`، نص على الأحمر `#FDCBC9`، أحمر فاتح `#F6A7A4`، باهت `#FFEEEC`
- أزرق: شريط `#264892`، غامق `#193062`، نص `#9EBFFF`، رابط `#76A4FF`
- أخضر: `#0F3C29`، نص `#98CEB1`، خط قسم `#255A36`، عنوان `#9FCCAA`

## 4. لون لكل قسم
كل قسم له عائلة لون واحدة: عنوان + خط 2px أعلى القسم + وهج شعاعي عند زاوية يتلاشى عند 40%.
`#9FCCAA/#255A36` · `#9EBFFF/#264892` · `#F6A7A4/#802D30` · `#E8B19B/#743B24` · `#C1C397/#4F511D` · `#97CCC0/#0A2520` · `#C9AFFD/#25173B` · `#B6B7FF/#1C1943` · `#ACC4C9/#172225`

## 5. الخطوط
- لاتيني: **Saira**، وزن متغيّر 100–900، العرض 50–125%، المستخدم عمليًا 600.
- مونو: **Cascadia Mono** (الموقع واللعبة)، و**JetBrains Mono** داخل اللعبة. محمّل بنطاق `U+0600–06FF` أيضًا.
- عربي: لا يوجد خط عربي مضمّن في الموقع ولا في اللعبة؛ النص العربي يسقط على خط النظام. **التوصية: IBM Plex Sans Arabic 500/600 للعربي مع Saira 600 للاتيني والأرقام.**
- لا `uppercase` ولا `letter-spacing` على العربي؛ التمييز بالوزن واللون.

| الدور | المقاس | ملاحظة |
|---|---|---|
| H1 | 36px / 1.3 | Saira 600 |
| H2 | 30px / 1.3 | Saira 600 |
| نص قسم | 18.4px / 1.5 | بلون القسم |
| نص أساسي | 16px / 1.3 | Saira 600 |
| نص ثانوي | 14px / 1.4 | — |
| ليبل كابيتال | 10px | تباعد `.12em` |
| شريط بانل | 10.5px | تباعد `.19em` |
| مونو | 11px | تباعد `.16em` |
| زر | 14–16px | كابيتال، تباعد `.06em` |

## 6. الشعار والوردمارك واللمعة
- الشعار: كرة أرضية داكنة بلهب أحمر على أشعة شعاعية. الأصل SVG مضمّن، وأيقونة `apple-touch-icon.png` 180×180.
- الوردمارك: Cascadia Mono 600، 22.4px، تباعد `-0.04em`، لون `#EA7877` مع وهج أحمر بثلاث طبقات.
- **اللمعة**: مستمرة (لا تحتاج hover)، دورة 3.5s `linear infinite`:

```css
.wordmark {
  font-family: 'Saira', sans-serif;
  font-weight: 600; font-size: 22.4px; letter-spacing: -0.04em;
  background-image: linear-gradient(100deg, #EA7877 40%, #FDCBC9 50%, #EA7877 60%);
  background-size: 200% 100%;
  background-position: 100% 0;
  background-repeat: no-repeat;
  -webkit-background-clip: text; background-clip: text;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 0 6px rgba(234,120,119,.45));
  animation: wordmark-shine 3.5s linear infinite;
}
@keyframes wordmark-shine {
  0%, 20% { background-position: 100% 0; }   /* وقفة */
  70%, 100% { background-position: 0 0; }    /* مرور ثم وقفة */
}
@media (prefers-reduced-motion: reduce) { .wordmark { animation: none; background-position: 50% 0; } }
```
على صورة: طبقة `::after` بنفس التدرّج + `mix-blend-mode: screen` + نفس حركة `background-position`.
نفس الأسلوب مستخدم في اللعبة على أسماء اللاعبين (زاوية 100°، مدة 3.5s).

## 7. الخريطة والضباب والنقش
```css
.map { position: relative; overflow: hidden; background: #0D1416; }

.map::before {                     /* خطوط كنتورية */
  content: ""; position: absolute; inset: 0;
  background-image: repeating-radial-gradient(circle at 30% 40%,
    transparent 0 38px, rgba(255,255,255,.045) 38px 39px);
  -webkit-mask-image: radial-gradient(#000 0%, transparent 90%);
  mask-image: radial-gradient(#000 0%, transparent 90%);
}

.map-fog {                         /* ضباب */
  position: absolute; inset: -10%;
  background:
    radial-gradient(38% 26% at 22% 34%, rgba(178,193,187,.16), transparent 62%),
    radial-gradient(30% 22% at 58% 22%, rgba(178,193,187,.13), transparent 60%),
    radial-gradient(42% 28% at 74% 62%, rgba(178,193,187,.11), transparent 64%);
  filter: blur(14px);
  mix-blend-mode: screen;
  animation: fog-drift 48s ease-in-out infinite alternate;
}
@keyframes fog-drift {
  from { transform: translate3d(-2%,0,0) scale(1); }
  to   { transform: translate3d(2%,-1%,0) scale(1.06); }
}
@media (prefers-reduced-motion: reduce) { .map-fog { animation: none; } }
```
- لون الضباب المقروء من الصورة: `#B2C1BB` بشفافية 10–16%.
- التظليل القطري في البانلات: `repeating-linear-gradient(115deg, A 0 16.314px, B 16.314px 32.627px)` مع `background-size: 36px 100%` وشفافية 4–6%.
- نقش البانل (`--wa-pattern`): طبقة `::after` بـ`background-position: 50%` و`mask-image: radial-gradient(#000 0%, transparent 90%)`.
- شرائط متحركة: `background-position` من `0 0` إلى `36px 0` كل 2.5s linear.

## 8. ألوان اللعبة الوظيفية
| الدور | خلفية | حد | نص |
|---|---|---|---|
| المستوى (سداسي) | `#422968` | `#663FA0` | `#B48EF9` |
| ندرة أزرق | `#1B366D` | `#2B53A9` | `#9EBFFF` |
| ندرة بنفسجي | `#422968` | `#663FA0` | `#B48EF9` |
| ندرة أحمر | `#602223` | `#943437` | `#F6A7A4` |
| ذهبي (ثانوي / داعم) | `#4D3317` | `#775023` | `#C99C6E` (لمعة `#F7C882`) |
| موارد | `#10442E` | `#166947` | `#6BB992` |
| أيقونات | `#172225` | `#405F65` | `#4A6D74` |

## 9. التابات وشريط التنقل
- شريط التابات: ارتفاع 36px، خلفية `#0C1818`، حد سفلي `1px #090E0F`، النص عربي 10px.
- التاب النشط: خلفية `#172225`، نص `#CEDCDF`، حد سفلي `2px` بلون التمييز. غير النشط: `#7AA1A9` بلا خلفية.
- شريط التنقل السفلي: ارتفاع 68px، خلفية `#0C1818`، 5 عناصر متساوية.
- أيقونة 22px بلون `#4A6D74`، والنشطة `#ACC4C9`؛ النص 10px عربي تحتها.
- شارة إشعار: دائرة 18px بلون `#A03A3C`، رقم أبيض 10px، أعلى يمين الأيقونة.

## 10. الكروت والأزرار
- كارت: خلفية `#172225`، زاوية 6px، حد `0 0 0 1px #090E0F` + `0 1px 0 1px #090E0F`، وللمرتفع `2px 2px 14px rgba(0,0,0,.6)`.
- كارت المعركة: علمان 22×16 (زاوية 2px، حد 1px `#090E0F`)، اسم في النص، تايمر مونو 12px `#B5CBCF`، شريط تقدم 6px (زاوية 3px، تعبئة تدرّج 115°)، بادج دائرة 20px بخلفية `#0C1818` وحد بلون العنصر.
- زر أساسي: تدرّج 45° `#943437 → #602223`، نص `#FDCBC9`، 48px (داخل اللعبة 44px)، زاوية 6px.
- زر ثانوي: تدرّج 45° `#25373A → #0D1416`، نص `#ACC4C9`.
- زر تأكيد: تدرّج 45° `#0F3C29 → #0D1416`، نص `#98CEB1`.
- زر محدد (outlined): خلفية `rgba(0,0,0,.25)`، حد 1px `#775023`، نص `#C99C6E`.
- زر مقفول: نفس المحدد بشفافية 45% + شيب «داعم» بخلفية `#4D3317` وحد `#775023` ونص 9px + قفل 12px.
- قيم الظل الصلبة المتاحة في اللعبة: `1px 1px 0 #000`، `0 2px 10px #00000040`، `2px 2px 4px #00000040`.
- الزوايا: `2px` · `4px` · `6px` · `99px` (pill). الحدود: solid 1px/2px/3px، dashed 2px/4px.

## 11. المسافات والشبكة والحركة
- وحدة الشبكة 4px (4 → 48). حاوية الموقع 1000px مع `padding: 8px 12px`. الهيدر 64px. الهيرو 670px. القسم ~500px.
- نقطة تحوّل واحدة عند 1024px.
- hover: `transform` بمدة `.32s cubic-bezier(.22, 2.2, .4, 1)`؛ ألوان `.15s ease`؛ ظهور `opacity` `.2–.4s cubic-bezier(.4, 0, .2, 1)`.
- `prefers-reduced-motion` محترم في كل الحركات.

## 12. نبرة الكلام
جافة وواثقة وساخرة من البيروقراطية بلا مبالغة، بجمل قصيرة ومصطلح رسمي في غير موضعه:
«Democracy, With Tanks» · «You can buy a nice hat. Not a war.» · «Victory is still earned the old-fashioned way: with ammo.» · «Patriotism is optional. Reputation is not.»
في العربي: نفس البرود، بلا علامات تعجّب، والجملة الأخيرة هي المفصل.

## 13. التطبيق على موقع البوت
1. البنفسجي المتدرّج ← الأحمر `#943437 → #602223`.
2. الخلفية السوداء ← `#0D1416` بنقش كنتوري ووهج فحمي.
3. شعار AoN ← شعار WarEra الرسمي + أيقونة 180×180.
4. الخط ← IBM Plex Sans Arabic للعربي وSaira للأرقام واللاتيني.
5. الكروت: زاوية 6px وحلقة 1px بدل الظل الناعم.
6. الأزرار: تدرّج أحمر 45°، كابيتال بتباعد `.06em` (بلا كابيتال ولا تباعد على العربي).
7. لون لكل قسم + خط 2px فوقه + وهج بنفس اللون.

```css
:root {
  --we-bg:#0D1416; --we-bg-deep:#090E0F; --we-surface:#131C1E; --we-surface-2:#172225;
  --we-panel-from:#293D41; --we-hairline:rgba(255,255,255,.07);
  --we-ink:#B5CBCF; --we-ink-2:#7AA1A9; --we-ink-3:#4A6D74; --we-ink-bright:#CEDCDF;
  --we-red:#943437; --we-red-deep:#602223; --we-red-ink:#F6A7A4; --we-red-pale:#FDCBC9;
  --we-blue:#264892; --we-blue-deep:#193062; --we-blue-ink:#9EBFFF; --we-link:#76A4FF;
  --we-green:#0F3C29; --we-green-ink:#98CEB1;
  --we-radius:6px;
  --we-ring:0 0 0 1px var(--we-bg-deep), 0 1px 0 1px var(--we-bg-deep);
  --we-shadow:0 0 0 1px var(--we-bg-deep), 0 1px 0 1px var(--we-bg-deep), 2px 2px 14px rgba(0,0,0,.6);
  --we-ease:cubic-bezier(.4,0,.2,1); --we-spring:cubic-bezier(.22,2.2,.4,1);
  --we-font:'Saira','IBM Plex Sans Arabic',system-ui,sans-serif;
  --we-mono:'Cascadia Mono','JetBrains Mono',ui-monospace,monospace;
}
```

## 14. ما لم يُغطَّ
`app.warera.io` يقف على شاشة تسجيل الدخول ولا توجد جلسة محفوظة. المغطى من صور حسابك: الخريطة، المخزون، التابات، شريط التنقل، الكروت، الأزرار، البادجات. غير المغطى: المودالات، حالات hover/focus، الجداول الطويلة.

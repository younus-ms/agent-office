# تقرير الاختبار: ما جُرّب فعلًا وما لم يُجرّب

## بيئة الاختبار

- Node.js 22.24.0 على لينكس (الكود مكتوب ليعمل على Node 18.17 فأحدث، والواجهة لا تحتاج أي أدوات بناء).
- متصفح Chrome (وضع headless) لعرض الشاشات ولقطاتها، بعرض 1440×980 للحاسب و390×844 للهاتف.
- لا توجد مفاتيح مزوّدين حقيقية في بيئة الاختبار، ولا هاتف أندرويد حقيقي.

## 1. اختبارات تكامل آلية: 44 فحصًا، كلها ناجحة

تشغيل: `npm test`. السكربت `tests/run.js` يشغّل السيرفر الحقيقي على مجلد بيانات مؤقت، ثم يكلّم الـAPI عبر HTTP
كما تفعل الواجهة.

| # | الفحص | النتيجة |
|---|---|---|
| 1 | health endpoint answers | ناجح |
| 2 | wrong password rejected | ناجح |
| 3 | admin login sets cookie and csrf | ناجح |
| 4 | bootstrap returns state | ناجح |
| 5 | mutation without csrf rejected | ناجح |
| 6 | agent created | ناجح |
| 7 | agent folder created on disk | ناجح |
| 8 | provider key stored | ناجح |
| 9 | provider key never stored in plain text | ناجح |
| 10 | bootstrap shows masked key only | ناجح |
| 11 | manager dispatched task to a skilled agent | ناجح |
| 12 | task completed on the offline engine | ناجح |
| 13 | task output written to the agent outbox | ناجح |
| 14 | arabic request produced arabic output | ناجح |
| 15 | token ledger recorded usage | ناجح |
| 16 | task with an attached agent still runs under the offline engine | ناجح |
| 17 | daily agent token limit blocks the run | ناجح |
| 18 | admin can create a member | ناجح |
| 19 | member can sign in | ناجح |
| 20 | plan agent cap enforced for members | ناجح |
| 21 | plan provider cap enforced | ناجح |
| 22 | member cannot list users | ناجح |
| 23 | member cannot create users | ناجح |
| 24 | member cannot change plans | ناجح |
| 25 | member cannot change settings | ناجح |
| 26 | member cannot delete another user's agent | ناجح |
| 27 | agent file read refuses traversal | ناجح |
| 28 | static server refuses traversal | ناجح |
| 29 | logs endpoint returns audit entries | ناجح |
| 30 | logs export as CSV | ناجح |
| 31 | token ledger export as CSV | ناجح |
| 32 | CSP header present | ناجح |
| 33 | full interface served | ناجح |
| 34 | light interface served | ناجح |
| 35 | standalone page served | ناجح |
| 36 | i18n catalog complete for both languages | ناجح |
| 37 | provider test failure is reported, not thrown | ناجح |
| 38 | logout clears the session | ناجح |
| 39 | admin can sign in again for the provider test | ناجح |
| 40 | openai-compatible provider call returns the model text | ناجح |
| 41 | provider usage tokens are recorded | ناجح |
| 42 | provider test button succeeds against a reachable endpoint | ناجح |
| 43 | anonymous bootstrap refused | ناجح |
| 44 | login rate limit kicks in | ناجح |

الفحصان 40 و41 و42 يعملان بنداء HTTP حقيقي إلى خادم وهمي متوافق مع OpenAI على `127.0.0.1`،
أي أن مسار المزوّد الحقيقي (ترويسة Authorization، جسم الطلب، قراءة `choices` و`usage`) مُختبر، لا المحرك التجريبي فقط.

## 2. فحص بصري

فُتحت كل شاشة في Chrome وأُخذت لقطات في `docs/screenshots/`:

| الملف | ما يوضحه |
|---|---|
| 01-login.png | شاشة الدخول |
| 02-office.png | المكتب، 5 مكاتب، لوحة الوكيل |
| 03-office-selected.png | اختيار مكتب وتفاصيل الوكيل |
| 04-tasks.png | لوحة المهام بأربعة أعمدة ومهام منتهية |
| 05-agents.png | جدول الوكلاء |
| 06-providers.png | مزوّدان مضافان، المفاتيح مقنّعة |
| 07-tokens.png | حاسبة التوكنات وكشف الصرف |
| 08-users.png | المستخدمون |
| 09-plans.png | الباقات الثلاث |
| 10-logs.png | السجلات |
| 11-settings.png | الإعدادات |
| 12-office-en.png | نفس المكتب بالإنجليزية واتجاه LTR |
| 13-light.png | النسخة الخفيفة |
| 14-standalone.png | صفحة الهاتف |
| 15-standalone-provider.png | إعداد المزوّد على الهاتف |
| 16-phone-office.png | المكتب على عرض 390 بكسل |

ما فُحص في اللقطات: اتجاه النص والأرقام، مقروئية المكاتب، عدم تجاوز النصوص حدود البطاقات،
ظهور القائمة على الهاتف، وعدم وجود أخطاء JavaScript في وحدة التحكم (سوى 401 متوقع قبل الدخول).

## 3. ما لم يُختبر، بصريح العبارة

- **لا مفتاح مزوّد حقيقي**. لم يُنفَّذ أي نداء إلى DeepSeek أو OpenAI أو Claude أو Gemini أو غيرها.
  المختبر هو المسار البرمجي عبر خادم وهمي متوافق مع OpenAI. أول نداء حقيقي سيكون من عندك.
- **لا هاتف أندرويد ولا iPhone حقيقي**. صفحة الهاتف عُرضت في متصفح سطح المكتب بعرض هاتف فقط.
- **لا APK**. لم يُبنَ تطبيق أندرويد أصلًا في هذه الحزمة، ولم يُجرَّب.
- **لا Docker**. لا يوجد Docker في بيئة البناء، فملفات `deploy/` لم تُشغَّل هنا. راجعها قبل النشر.
- **لا Vercel ولا Upstash ولا MySQL ولا ووردبريس**، ولا نشر على استضافة حقيقية.
- **لا اختبار حمل**. لم يُقس عدد المهام المتزامنة أو حجم `office.json` عند آلاف المهام.
- **لا مراجعة أمنية خارجية**. التحصينات مذكورة في `docs/FIXES.md` ومغطاة باختبارات، وهذا لا يعادل اختبار اختراق.
- **لا اختبار لموديل محلي فعلي** (llama-server / Ollama). الكود يستخدم نفس مسار OpenAI المتوافق، والمختبر هو ذلك المسار.

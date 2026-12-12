# Agent Office / مكتب الوكلاء

![screenshot](docs/screenshot.png)

---

## العربية

### ما هو المشروع

مكتب وكلاء ذكاء اصطناعي: غرفة فيها مكاتب، كل مكتب لوكيل له دور ومهارات ومحرك وذاكرة ومجلد حقيقي على القرص. المدير بيقرأ الطلب، ويقيّم كل وكيل على المهارات المطلوبة، ويسلّم الشغل لأقرب وكيل. كل حاجة بتتسجل في سجل قابل للتصدير.

سيرفر Node واحد بدون أي حزم خارجية: لا `npm install`، لا قاعدة بيانات خارجية، لا خدمة سحابية. انسخ المجلد وشغّل `node server.js`. البيانات في ملف واحد `data/office.json`.

### اللي بيعمل

- شاشة المكتب: مكاتب لكل وكيل، حالة كل مكتب، واستهلاك التوكنات لكل وكيل، وبطاقات مقروءة على الموبايل.
- المدير بيوزّع المهام حسب المهارات، مع حد توكنات يومي لكل وكيل وحدود الباقة مطبقة وقت التشغيل.
- مزودون جاهزون: DeepSeek، OpenAI، Claude، Gemini، GLM، Qwen، Kimi، Manus، OpenRouter، Groq، وأي مزود متوافق مع OpenAI، بالإضافة إلى محرك تجريبي يشتغل بدون إنترنت، وموديل محلي عبر llama-server أو Ollama أو LM Studio.
- مفاتيح API لكل مستخدم مشفّرة بـ AES-256-GCM، وما بترجعش كاملة أبدًا.
- مستخدمون بثلاثة أدوار، باقات اشتراك بحدود فعلية، حاسبة توكنات مع تنبيه قبل النفاد، لوحة مهام، وسجلات قابلة للتصدير JSONL و CSV.
- عربي وإنجليزي مع لغة افتراضية من الإعدادات.
- واجهة كاملة، ونسخة خفيفة على `/light`، وصفحة موبايل على `/standalone` بتحفظ الوكلاء والمفاتيح والتاريخ على الجهاز نفسه وتكلّم المزود مباشرة وتعمل طابور للمهام وقت انقطاع الشبكة.

### التشغيل

المتطلب: Node.js 18.17 أو أحدث. مافيش `npm install`.

```bash
node server.js
```

العنوان: http://localhost:4173

- أول تشغيل بيعمل حساب مدير ويطبع كلمة المرور ويحفظها في `data/initial-admin.txt`. غيّرها من صفحة المستخدمين وبعدها امسح الملف.
- بيانات تجريبية (بعد ما السيرفر يقوم): `node scripts/seed-demo.js`
- النسخة الخفيفة: `node server.js --light` ثم http://localhost:4173/light
- صفحة الموبايل: http://localhost:4173/standalone
- ويندوز: `start-windows.bat` (الجهاز نفسه)، `start-light-windows.bat` (الواجهة الخفيفة)، `start-lan-windows.bat` (متاح من الموبايل على نفس الشبكة).
- الاختبارات: `npm test`

### اللي اتجرّب واللي ما اتجرّبش

اتجرّب هنا في 12 ديسمبر 2026 على Node 22.24 لينكس:

- `npm test`: 44 فحص من 44 ناجحة (دخول، CSRF، صلاحيات، حدود الباقات، حساب التوكنات، تصدير، حماية المسارات، ترويسات الأمان).
- تشغيل السيرفر، إنشاء حساب المدير، `seed-demo`، الدخول من المتصفح (Chrome headless)، وتصوير شاشة المكتب. الصورة اللي فوق من التشغيل الفعلي، وفيها أربع وكلاء تجريبيين.

ما اتجرّبش:

- مافيش مفتاح مزوّد حقيقي. مسار المزود اتجرّب على خادم وهمي متوافق مع OpenAI، مش على DeepSeek أو OpenAI أو غيرهما.
- مافيش Docker ولا Vercel ولا MySQL ولا ووردبريس ولا نشر على استضافة حقيقية. ملفات `deploy/` موجودة لكن ما اتشغّلتش هنا.
- مافيش موبايل حقيقي. صفحة `/standalone` اتعرضت في متصفح بعرض موبايل بس. المستودع ما فيهوش APK.
- مافيش اختبار حمل، ولا مراجعة أمنية خارجية.
- مافيش تجربة لموديل محلي فعلي (llama-server أو Ollama).

### الملفات الجاهزة على Drive

https://drive.google.com/drive/folders/1rQ4IllLQZt7q_tcsxM2za0WncMagh6J_

- `agent-office-7.0.0.zip` نسخة السيرفر
- `agent-office-6.0.x.apk` تطبيق أندرويد من مرحلة سابقة، مش موجود في المستودع ده
- `agent-office-wp-0.7.0-source.zip` نسخة ووردبريس
- خطة العمل والدراسات في مجلد `Agent-Office-Project`

---

## English

### What this is

An office of AI agents. A room with desks, one per agent, each with a role, skills, an engine, a memory and a real folder on disk. A manager agent reads the request, scores every agent against the required skills and hands the work to the best match. Everything is written to an exportable audit log.

It is one Node server with zero external dependencies: no `npm install`, no external database, no cloud service. Copy the folder and run `node server.js`. State lives in one file, `data/office.json`.

### What works

- Office view with desks, live status and token usage per agent, plus a readable card grid on phones.
- Manager dispatch by skills, with per-agent daily token limits and plan caps enforced at run time.
- Provider presets: DeepSeek, OpenAI, Claude, Gemini, GLM, Qwen, Kimi, Manus, OpenRouter, Groq, any OpenAI-compatible endpoint, an offline demo engine that needs no internet, and local models through llama-server, Ollama or LM Studio.
- Per-user API keys encrypted with AES-256-GCM, never returned in full.
- Users with three roles, subscription plans with real limits, a token calculator with alerts, a task board, and logs exportable as JSONL and CSV.
- Arabic and English with a configurable default language.
- A full interface, a light page at `/light`, and a phone page at `/standalone` that keeps agents, keys and history on the device, calls the provider directly and queues tasks while offline.

### How to run

Requirement: Node.js 18.17 or newer. No `npm install`.

```bash
node server.js
```

URL: http://localhost:4173

- The first start creates an admin account, prints the password and saves it to `data/initial-admin.txt`. Change it on the Users page, then delete the file.
- Demo data (with the server running): `node scripts/seed-demo.js`
- Light interface: `node server.js --light`, then http://localhost:4173/light
- Phone page: http://localhost:4173/standalone
- Windows: `start-windows.bat` (this PC), `start-light-windows.bat` (light UI), `start-lan-windows.bat` (reachable from a phone on the same network).
- Tests: `npm test`

### What was tested and what was not

Tested here on December 12, 2026, on Node 22.24 on Linux:

- `npm test`: 44 of 44 checks passed (auth, CSRF, permissions, plan limits, token accounting, exports, path traversal guards, security headers).
- Started the server, created the admin account, ran `seed-demo`, signed in from a browser (headless Chrome) and captured the office screen. The image above is that run, showing four demo agents.

Not tested:

- No real provider key. The provider path was tested against a local OpenAI-compatible stub, not against DeepSeek, OpenAI or any other live service.
- No Docker, no Vercel, no MySQL, no WordPress and no deployment to a real host. The files in `deploy/` were not run here.
- No real phone. `/standalone` was opened in a desktop browser at phone width only. This repository has no APK.
- No load test and no external security review.
- No real local model (llama-server or Ollama).

### Files on Drive

https://drive.google.com/drive/folders/1rQ4IllLQZt7q_tcsxM2za0WncMagh6J_

- `agent-office-7.0.0.zip`: the server build
- `agent-office-6.0.x.apk`: an Android app from an earlier stage, not part of this repository
- `agent-office-wp-0.7.0-source.zip`: the WordPress build
- The business plan and studies are in the `Agent-Office-Project` folder

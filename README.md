<div dir="rtl">

# Agent Office — مكتب الوكلاء

</div>

# Agent Office

> **مكتب وكلاء ذكاء اصطناعي محلي: أدوار ومهام ومحركات ومتابعة.**
>
> A local office of AI agents: roles, tasks, engines and oversight.

<div dir="rtl">

## عن المشروع

مكتب وكلاء ذكاء اصطناعي بيشتغل على جهازك: تضيف وكلاء، لكل واحد دور ومحرك ومجلد وذاكرة، والمدير بيوزّع المهام حسب المهارات. فيه صندوق وارد وصادر، لوحة مهام، حدود استهلاك لكل وكيل، مستخدمين وحسابات، ومزودين (DeepSeek، OpenAI، Claude، Gemini، GLM، Qwen، Kimi، Manus، OpenRouter، Groq، موديلات محلية). موجّه لفرق صغيرة وفرديين عايزين يشغّلوا أكثر من وكيل على مشروع واحد بترتيب، ونسخة خفيفة لماشين أضعف.

</div>

## About

An AI agent office that runs on your own machine: you add agents, each with a role, an engine, a folder and memory, and a manager routes tasks by required skills. It has an inbox and outbox, a kanban board, per-agent usage limits, users and accounts, and many providers (DeepSeek, OpenAI, Claude, Gemini, GLM, Qwen, Kimi, Manus, OpenRouter, Groq, local models). Built for small teams and solo builders who want several agents on one project without chaos, plus a lighter edition for weaker machines.

<div dir="rtl">

## لقطات من التطبيق

</div>

<table>
<tr><td align="center"><img src="docs/screenshots/01-login.png" width="440" alt="Sign-in"><br><sub>تسجيل الدخول · Sign-in</sub></td><td align="center"><img src="docs/screenshots/02-office.png" width="440" alt="Office and tasks"><br><sub>المكتب والمهام · Office and tasks</sub></td></tr>
<tr><td align="center"><img src="docs/screenshots/03-tasks.png" width="440" alt="Task board"><br><sub>لوحة المهام · Task board</sub></td><td align="center"><img src="docs/screenshots/04-agents.png" width="440" alt="Agents and roles"><br><sub>الوكلاء وأدوارهم · Agents and roles</sub></td></tr>
<tr><td align="center"><img src="docs/screenshots/05-settings.png" width="440" alt="Settings"><br><sub>الإعدادات · Settings</sub></td><td align="center"><img src="docs/screenshots/06-mobile.png" width="440" alt="Mobile view"><br><sub>على الموبايل · Mobile view</sub></td></tr>
</table>

<div dir="rtl">

## المزايا

- وكلاء بأدوار ومحركات ومجلدات وذاكرة مستقلة
- مدير بيوزّع المهام حسب المهارات
- صندوق وارد/صادر ولوحة مهام لكل وكيل
- حدود استهلاك وتوكنات لكل وكيل ولكل مستخدم
- مزودون متعددون مع محرك تجريبي بدون إنترنت
- نسخة خفيفة، وتشغيل على LAN، وبناء Vercel وووردبريس وأندرويد

</div>

## Features

- Agents with their own role, engine, folder and memory
- A manager that routes tasks by required skills
- Inbox/outbox and a task board per agent
- Usage limits and token accounting per agent and per user
- Many providers plus an offline demo engine
- A light edition, LAN mode, and Vercel, WordPress and Android builds

<div dir="rtl">

## التشغيل

</div>

```bash
npm start                 # http://localhost:4173
node scripts/seed-demo.js  # demo agents and tasks
npm run start:light        # lighter edition
```

<div dir="rtl">

أول تشغيل بيعمل حساب مدير ويحفظ كلمة مروره في `data/initial-admin.txt`.

</div>

First run creates an admin account and writes its password to `data/initial-admin.txt`.

## Tech stack

Node.js (no external runtime deps for the core server), HTML/CSS/JavaScript UI, JSON/file storage

---

<div dir="rtl">

التوثيق التفصيلي السابق (واجهات API، الأمان، تفاصيل البناء) محفوظ كما هو في [`docs/README-full.md`](docs/README-full.md).

</div>

**Full previous documentation** (API, security notes, build details) is preserved in [`docs/README-full.md`](docs/README-full.md).

---

<div dir="rtl">

الملفات التنفيذية الجاهزة (APK / HTML مبني / ZIP) تُطلب من صاحب المشروع.

</div>

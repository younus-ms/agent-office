# Agent Office 7.0.0

An office of AI agents. A room of desks, one per agent, each with a role, skills, an engine,
a memory and a real folder on disk. A manager agent reads the request, scores every agent
against the required skills and hands the work to the best match. Everything is written to an
exportable audit log.

Rebuilt from scratch on Node.js with **zero external dependencies**: no `npm install`, no database,
no cloud service. Copy the folder, run `node server.js`.

## Run it

Windows: install Node.js 18+, then `start-windows.bat` (this PC), `start-light-windows.bat` (light UI)
or `start-lan-windows.bat` (reachable from a phone on the same Wi-Fi).
Linux/macOS: `node server.js` or `./start.sh`.

The first start creates an admin account, prints the password and writes it to
`data/initial-admin.txt`. Change it on the Users page, then delete the file.

## What it does

- Office view with desks, live status and token usage per agent; a readable card grid on phones.
- Manager dispatch by skills, with per-agent daily token limits and plan caps enforced at run time.
- Ten provider presets (DeepSeek, OpenAI, Claude, Gemini, GLM, Qwen, Kimi, Manus, OpenRouter, Groq,
  plus a custom OpenAI-compatible endpoint), an offline demo engine, and local models through
  llama-server / Ollama / LM Studio.
- Per-user API keys encrypted with AES-256-GCM, never returned in full.
- Users with three roles, subscription plans with real limits, token calculator with alerts,
  task board, exportable logs (JSONL and CSV), Arabic and English with a configurable default.
- A light page (`/light`) and a phone page (`/standalone`) that keeps agents, keys and history on the
  device, calls the provider directly and queues tasks while offline.

## Not included

- **No Android APK.** There is no Android SDK and no real device in the build environment, and earlier
  APKs crashed on the phone despite emulator testing. `/standalone` is the phone path: installable
  from the browser and offline-capable.
- **No WordPress plugin here.** The original plugin source survived and is handed over separately.
- **No Vercel build.** This build keeps state in a file on disk; Vercel needs an external store.

Full details, install steps and the honest status of every piece are in `README.md` at the root (Arabic).
Security notes: `docs/SECURITY.md`. Fixes: `docs/FIXES.md`. Test report: `docs/TESTING.md`.

## Tests

```bash
npm test
```
Starts the server on a temp data folder and runs 44 checks over HTTP: auth, CSRF, permissions,
plan limits, token accounting, provider calls, exports, traversal guards and security headers.

MIT licensed.

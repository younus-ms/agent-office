# Security notes

## What is protected, and how

| Area | Measure | Where |
|---|---|---|
| Passwords | scrypt with a random 16-byte salt per user, 32-byte key, timing-safe comparison | `src/crypto.js` |
| Provider API keys | AES-256-GCM with a random IV and auth tag; the data key comes from `OFFICE_DATA_KEY` or `data/.data-key` (mode 0600) | `src/crypto.js` |
| Key display | Only the last four characters are ever returned; the plaintext is never in any API response | `src/api.js` |
| Sessions | Random 32-byte id in an HttpOnly, SameSite=Strict cookie; only the SHA-256 of the id is stored; sliding expiry, `Secure` when `OFFICE_SECURE_COOKIE=1` | `src/session.js` |
| CSRF | Per-session token, required on every POST/PATCH/DELETE, compared with a timing-safe check | `src/api.js` |
| Brute force | 10 login attempts per IP per 5 minutes, then the account locks for 15 minutes after 8 failures | `src/api.js`, `src/accounts.js` |
| Abuse | 600 API requests per IP per minute, 6 provider tests per user per minute, 5 sign-ups per IP per 15 minutes | `server.js`, `src/api.js` |
| Headers | CSP (no inline scripts), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, COOP | `src/http.js`, `server.js` |
| Path traversal | Resolved paths must stay inside their parent, for agent files and static files | `src/util.js` (`safeJoin`), `src/agents.js`, `src/http.js` |
| Input | Length caps and type checks on every field, JSON body limit 512 KB by default | `src/util.js`, `src/api.js` |
| Authorization | Role check per route, ownership check for agents and provider keys, plan feature checks | `src/api.js`, `src/accounts.js` |
| Audit | Every meaningful event with user, IP, and ids only. No keys, no passwords, no tokens | `src/log.js` |
| Errors | Generic 500 to the client, provider errors truncated to 300 characters, no stack traces over HTTP | `src/api.js` |

## What you should do on a real deployment

1. Change the admin password on first sign-in and delete `data/initial-admin.txt`.
2. Put it behind HTTPS (Caddy or nginx examples in `deploy/`) and set `OFFICE_SECURE_COOKIE=1`
   and `OFFICE_TRUST_PROXY=1`.
3. Set `OFFICE_DATA_KEY` to a long random value and back it up separately from the data folder.
   Without it, stored provider keys cannot be decrypted.
4. Restrict who can reach the port. `OFFICE_HOST=0.0.0.0` exposes it to your whole network.
5. Back up `data/` regularly. It holds the state, the logs, the agent folders and the data key.
6. Give each person their own account. Do not share the admin account.

## Known limits of this build

- **Single process, file storage.** `data/office.json` is written atomically and writes are serialized,
  which is safe for one server process. Running two processes on the same data folder is not supported.
- **No password reset by email.** An admin resets a password from the Users page, or you run
  `node scripts/reset-admin.js` with the server stopped.
- **No 2FA.** Sessions expire after 12 hours by default.
- **Provider keys are decrypted in memory** for each run. A full server compromise means a key compromise;
  that is true of any design that has to call the provider for you.
- **Standalone page**: keys live in the phone browser's local storage. That is convenient and it is not
  encrypted. The page says so. Clear the data from the Backup tab on a shared device.
- **No vulnerability scan of the running host.** The code paths above are covered by tests, but nothing
  here replaces a penetration test of your own deployment.

## Reporting

If you find a problem, note the version (`7.0.0`), the exact request or screen, and the log line
from `data/logs/`. The log entry ids make it possible to reproduce the path.

# Agent Office - Android app (v5.5.0)

A native Android app for the Agent Office. It is not a web wrapper: there is no
WebView anywhere in it. Every screen is built from real Android views
(TextView / EditText / LinearLayout / ScrollView) and talks to the same API the
v5.1.3 office server already serves. All office data stays on the server; the
phone keeps only the server address, the login session and the chosen language.

## Screens

| Screen | What it does |
| --- | --- |
| Server setup | address field + "Test the connection" (calls `/api/health`) + save |
| Sign in | email + password -> `/api/auth/login`, session kept on the phone |
| Office | counters, new-task box, run, follow it to the result, recent tasks |
| Tasks | every task newest first, with its steps, the agent, and the result |
| Log | the last 100 events from `/api/log` |
| Account | user, usage (tokens / tasks / cost), language switch, sign out, change server |

Bottom tab bar, Arabic (RTL) by default, English toggle on the account screen,
dark theme through `values-night` (follows the system setting), app icon and a
splash screen.

## Build

```sh
ANDROID_SDK_ROOT=/path/to/android-sdk sh build-apk.sh
```

Needs a JDK with `javac` (not a JRE) plus an Android SDK with build-tools and a
platform. The script finds a JDK through `JAVA_HOME` or `/downloads/jdk17`, and it
stops with a clear error if compilation fails instead of shipping a half-built
APK. Steps: aapt2 compile -> aapt2 link -> javac -> d8 -> zip classes.dex ->
zipalign -> apksigner with a local debug key.

Output: `agent-office.apk` (package `com.agentoffice.app`, minSdk 24, targetSdk 34,
versionName 5.5.0, versionCode 5).

The signing key is not in this project. It lives at `$AGENT_OFFICE_KEYSTORE`
(default `~/.agent-office/release.keystore`) and its password comes from
`KS_PASS` / `KEY_PASS` or from `~/.agent-office/keystore.pass` (mode 600). The
first build on a new machine generates a 4096-bit key there and writes the
password to that file. Nothing secret is written into the tree.

## Check the APK without a device

```sh
ANDROID_SDK_ROOT=/path/to/android-sdk sh verify-apk.sh
```

It prints PASS/FAIL for: the APK exists, the package name, versionName 5.5.0 and
versionCode 5, minSdk 24, targetSdk 34, the Arabic and English labels, the
launchable activity, the INTERNET permission, the absence of
ACCESS_NETWORK_STATE, the v2/v3 signature, `debuggable` absent, `allowBackup`,
`networkSecurityConfig`, `filterTouchesWhenObscured`, the cleartext state, every
app class in `classes.dex`, no WebView, no `android.util.Log`, and a Keystore
reference.

Signer fingerprint (SHA-256)
eaf1450d39525dfa67b865e071a0568ebf48c055dae8e9659baf2a47e0860b4c

The signing key was rotated in 5.5.0, so a phone that still has 5.4.x installed
must uninstall it first: Android refuses an update signed with a different key.

`audit.py` is the security check used for the review: 30 source and behaviour checks,
3 delivery checks and 10 APK checks.

```sh
python3 audit.py --tree . --apk agent-office.apk
```

## Files

- `app/AndroidManifest.xml` - four activities: `MainActivity` (launcher router,
  no UI), `SetupActivity`, `LoginActivity`, `HomeActivity`.
- `MainActivity.java` - no server -> setup; no session -> sign in; both -> office.
- `SetupActivity.java` - normalizes the address, probes `/api/health` before saving.
- `LoginActivity.java` - `/api/auth/login`; the session cookie is written to
  `Prefs` before the screen moves on.
- `HomeActivity.java` - the four tabs. `refresh()` reads `/api/state`; the office
  tab submits with `POST /api/tasks` and then polls `GET /api/tasks/:id` every
  1.5 s until the task finishes; tasks show their subtasks, agent and result;
  the log tab reads `/api/log?limit=100`; the account tab shows `/api/state.usage`.
- `Api.java` - every network call in one place (probe, login, logout, state,
  submitTask, task, log, usage). Work on a worker thread, answers on the UI
  thread, keeps the session cookie and sends it on every request.
- `Net.java` - URL policy, no Android imports: `origin()` (scheme://host:port),
  `normalize(raw, allowHttp)` (https by default; http only when the person
  allowed that exact address), `maySendCookie()`, `safeId()`, `clampLimit()`,
  `sha256()`.
- `Prefs.java` - what the phone keeps: the server address, the session sealed
  with AES/GCM under a key in the Android Keystore, the session's origin and
  timestamp (30-day expiry), the addresses the person allowed to be used without
  encryption, and the first certificate fingerprint seen per origin.
- `Err.java` - turns a short error code (`timeout`, `dns`, `tls`, `connect`,
  `redirect`, `cert_changed`, `bad_id`, `http_407`...) into an Arabic or English
  sentence. The exception text never reaches a screen.
- `app/res/xml/network_security_config.xml` - system trust anchors only.
- `Lang.java` - applies the chosen language (and RTL) before a screen inflates.
- `app/res/` - Arabic default strings + `values-en`, light and `values-night`
  colors, styles, card/button/chip drawables, three layouts, icons and splash.

## Security (v5.5.0)

The full list, with before/after proof, is in the delivery report. In short:

| Item | What the app does now |
| --- | --- |
| Certificate | Checked inside the TLS handshake by a TrustManager that wraps the platform one, so a request body (and a password) is never written to a socket whose certificate has not been accepted. |
| Pinning | The public key of the leaf and of its issuer are pinned, not the certificate: a Let's Encrypt renewal under the same issuer keeps working, and only a genuinely different key asks the person. First contact is refused until the fingerprint is accepted. |
| Plain http | Only for this machine or the local network (127/8, 10/8, 172.16/12, 192.168/16, *.local), only after the warning, and the allowance expires after 24 hours. |
| Temporary passwords | The server refuses everything but /api/auth while an account still has a temporary password; the app now has a change-password screen and follows `mustChangePassword` and `must_change_password`. |
| Transport | https is the default. A typed `http://` address shows a warning that names what is exposed, and nothing is sent until the person confirms; the confirmation covers that exact origin only. |
| Session | The cookie is sealed with a Keystore AES/GCM key, bound to the origin that issued it, never sent on the `/api/health` probe, and cleared when the address changes. Expires after 30 days. |
| TLS | The first certificate seen per origin is remembered; a different one stops the request and asks the person on the setup screen (trust on first use). |
| Requests | Redirects are refused, the answer body is capped at 2 MB, task ids are validated before they enter a URL, requests run on a 3-thread pool, and errors are short codes. |
| Device | `FLAG_SECURE` on the office screen, `filterTouchesWhenObscured` on the three input screens, no `ACCESS_NETWORK_STATE`, `allowBackup=false`. |
| Build | targetSdk 34, signing key outside the project, passwords from the environment. |

The APK still declares `usesCleartextTraffic="true"` on purpose: the office may
run on the person's own machine at `http://192.168.x.x:4455`, which is what the
app is tested against. The rule that matters is enforced in code, not only in the
manifest.

- Counters in the office header are formatted with Western digits on purpose: the Arabic-Indic ٥ reads like a zero at small sizes, so `5 مهمة · 5 خلصت · 0 شغالة` is now unmistakable.

## Endpoints used

`GET /api/health` · `POST /api/auth/login` · `POST /api/auth/logout` ·
`GET /api/state` · `POST /api/tasks` · `GET /api/tasks/:id` · `GET /api/log` ·
`GET /api/usage`

No server changes were needed: all of these exist in v5.1.3.

## What was tested

See the delivery report. Build, signature and the static checks above were run
for real. What was or was not run on an emulator or a phone is stated there
plainly; no screenshot in this project is a mock-up.

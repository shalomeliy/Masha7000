# Security audit, second pass (2026-12-22)

Base: `docs/reviews/2026-12-05-security-audit.md` and the ZAP scan of 2026-12-18. Scope: every `/api` route (5 function files, 11 routes plus `assistant` modes tts / stt / stt-warm), Cloud Run server, `vercel.json`, secrets, `npm audit`, what goes to Claude.

## Fine (checked in code)

| Item | Result |
|---|---|
| Rate limits | Every route has one, including the new Gemini TTS, Israel STT, STT warm-up, access request, security alert mail (1 per type per 15 min, 20 a day). |
| CSRF / CORS | Every POST/DELETE checks exact `Origin`; no CORS headers on `/api`. GET `/api/claude-log` and `/api/assistant` need a session. |
| Login / 2FA | Google sign-in with PKCE + state, verified email only; TOTP is mandatory, codes single-use (atomic claim), lockout per address, per email and per day; recovery codes hashed. Linking Drive needs a 2FA-verified device. |
| Sessions | Server-side record, team looked up on every request, never kept in the cookie. |
| Multi-tenant | Team always comes from `requireManager`; `tenancy.test.ts` covers each route. Customer teams never write to the Claude log. |
| New voice routes | Voice, rate, mode and text length are allow-listed; characters and seconds counted against a monthly cap before the paid call; keys sent in headers, never in URLs. |
| Cloud Run | Same headers as Vercel from `vercel.json`, 12 MB body cap (413), real address taken from the end of `X-Forwarded-For`, path traversal guarded. |
| Secrets in git | No key patterns in any tracked file. |
| Vercel env vars | All secrets are type Sensitive. `RESEND_API_KEY` is now Sensitive (changed 2026-12-14). Only `FAULT_WHATSAPP` and `VITE_SENTRY_DSN` are plain "encrypted" (not secrets by design). |
| `npm audit` | 0 vulnerabilities, with and without dev dependencies (Firestore 9.4.1). |
| Alert mail | The "still open" item of 2026-12-05 (no push alert) is done: plain-text mail on lockout, refused sign-in, recovery code use, 2FA reset, new API key, new access. |

## Fixed in this audit

- `/api/assistant?stt` returned up to 800 characters of the speech provider's error to managers; now 200 (`api/assistant.ts`).
- `.gitignore` covered `*.local` only, so `claude-log-snapshot.local.json` and `free-commands-history.local.txt` (a copy of the Claude log, with workers' names) sat untracked and one `git add` away from being committed. Added `*.local.*`.

## Still open

1. **ISRAEL_STT_TOKEN**: last changed in Vercel 2026-11-30. I cannot tell whether that was after the token appeared in a thread. If not, rotate it: new value in Vercel (Sensitive) and in Cloud Run Secret Manager (`bash deploy/cloudrun/secret.sh ISRAEL_STT_TOKEN`), then redeploy. Needs the owner (production secret).
2. **What goes to Claude** (the owner's rule says personal details never go): the assistant context includes each active worker's **name, mobile number and notes (200 chars)**, plus certifications, department, constraints and 8 weeks of history. ID number, birth date, address and emergency contact are NOT sent (only if the manager says them aloud while adding or editing a worker). This matches `public/privacy.html`, and is behind an explicit consent card. If the rule is strict, the mobile number should be dropped from the context (`src/lib/assistant.ts`, the `mobile:` line). Decision for the owner: that changes how "who has number X" works.
3. Sentences Shali says aloud (may contain worker names) go to Google Gemini / Chirp (EU endpoint). Disclosed in the privacy page.
4. The sealed cookies/records share one key with no purpose label (no AAD). No exploitable path found (each consumer needs its own fields); low.
5. `/health` on Cloud Run answers without login and echoes the caller's own address. Harmless; remove when Cloud Run becomes primary.
6. Still as before: `style-src 'unsafe-inline'` in the CSP, no accredited penetration test, ZAP baseline only (signed out, passive).
7. Not checked this time: the Google API key restrictions in Google Cloud console (needs console access).

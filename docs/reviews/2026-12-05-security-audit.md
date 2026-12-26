# Security audit against the owner's checklist (2026-12-05)

Scope: every `/api` route (`api/signin.ts`, `api/manage.ts`, `api/forms.ts`, `api/assistant.ts`, `api/v1.ts`),
the Cloud Run server (`server/index.ts`), `vercel.json` headers, `npm audit --omit=dev`.

| Item | Status | Where |
|---|---|---|
| Passwords | No passwords stored at all: sign-in is Google; API keys and backup codes are kept only as hashes | `apiKeys.ts`, `mfa.ts` |
| Secure login + 2FA | Google sign-in + mandatory TOTP; a session reaches nothing but `/api/mfa` until a code is typed | `session.ts` `requireManager` |
| Brute force on login | Per address + per email + per day limits on codes; sign-in limited per address; locks logged | `rate.ts`, `mfa.ts` |
| Security headers | CSP, HSTS, nosniff, X-Frame-Options DENY, Referrer, COOP, CORP, Permissions-Policy; Cloud Run reads the same list | `vercel.json`, `server/vercelConfig.ts` |
| API keys / secrets | Server-only env vars; outside API keys random, stored as SHA-256 hashes, scoped read/write, per team | `apiKeys.ts` |
| Admin | Owner actions check owner on the server, team from the session only | `routes/owner.ts`, `tenancy.test.ts` |
| Rate limiting | Every route; this audit added the two that had none | `rate.ts` |
| CSRF | `SameSite=Lax` `__Host-` cookies + exact `Origin` check on every POST/DELETE | `http.ts` `sameOrigin` |
| CORS | No CORS headers anywhere: other sites cannot read answers | `http.ts` |
| Database | Every stored record sealed with AES-256-GCM; key rotation supported | `crypto.ts` |
| Monitoring | Security log (sign-ins, refusals, wrong codes, locks, every access change), Sentry | `audit.ts` |
| Backups | Weekly automatic copy + copy before every restore, in the owner's Drive | `src/lib/backup.ts` |
| Request flooding | Body size caps per route, 413 on Cloud Run | `http.ts` `readJson`, `server/index.ts` |

## Changed in this audit

- `GET /api/feedback` had no rate limit: added `feedbackRead` (120 / 10 min per address).
- `POST /api/logout` (sign out, delete account) had no rate limit: added `logout` (60 / 10 min per address).
- `/api/v1`: a flood of wrong keys over the limit was still written to the owner's API log and could push real
  calls out of it (it keeps the newest only). Now refused without being written.

## Still open (not fixed here)

- No push alert to the owner on suspicious activity: the security log records it, but he sees it only when he opens Settings > אבטחה.
- (FIXED 2026-12-18: Firestore upgraded 7.11.6 -> 9.4.1, `npm audit` shows 0; kv-firestore emulator test 6/6, verify 990 pass, e2e 22 pass.) `npm audit`: 6 moderate in `uuid` under `@google-cloud/firestore` (Cloud Run copy only). The bug needs a caller-supplied buffer, which this app never passes. The fix is a breaking Firestore major; leave for a planned upgrade.
- `/api/assistant?stt` returns up to 800 characters of the speech provider's error text to signed-in managers (debug aid). No secrets in it, but it could be shortened.
- CSP keeps `style-src 'unsafe-inline'` (needed by Google's sign-in button and inline styles).

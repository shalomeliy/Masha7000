# Spec: Email alert to the owner on suspicious security events

Status: draft (2026-12-18). Not built. Written at the owner's request after the 2026-12-05 security audit left "no push alert on suspicious activity" open (`docs/reviews/2026-12-05-security-audit.md`). Build after the course presentation (2026-12-20), not before.

## Context and observed problem

- `api/_lib/audit.ts` records every security event (sign-in, wrong two-step code, lock, recovery code, API key created, access added) in a sealed log. The owner sees it only when he opens Settings > אבטחה.
- So a stranger who keeps guessing codes, or a new API key nobody asked for, can sit unseen for days.
- The app already sends mail to the owner through Resend (`api/_lib/feedback.ts`, feature requests and fault reports), so the channel, the key and the recipient exist.

## Outcome

The owner gets one short email within a minute of a suspicious event, without opening the app, and never gets flooded.

## Scope

Which events send mail (first list, the owner may change it): `mfa-locked`, `signin-refused`, `recovery-used`, `mfa-reset`, `apikey-create`, `access-add`. Ordinary sign-ins and correct codes never send mail.

## Behaviour

- `audit()` stays the only place events are written. After the log line is written, if the event is on the list, it calls a new `alertOwner(env, entry)`.
- `alertOwner` sends one plain-text mail to the owner's address through Resend, reusing the key and sender of the feedback mail.
- Mail body: event name in Hebrew, time, shortened address (`shortIp`), the actor's email. Never a code, token, cookie or full address.
- Flood guard: at most one mail per event type per 15 minutes (a counter in `rate.ts` style), and at most 20 alert mails per day. Events over the limit are still logged, just not mailed.
- Failure never breaks the request: sending is wrapped like the log write; a refused or failed mail writes one `console.error` line without the key.
- Teams: only the root owner's events send mail. A customer team's events do not (tenancy rule in CLAUDE.md); they stay in their own log.

## Not in scope

Phone push, WhatsApp, SMS, an in-app settings screen to choose events (the list is fixed in code for now).

## Acceptance criteria

1. Each listed event, when logged, produces exactly one mail request to Resend with the expected subject; unlisted events produce none.
2. A second event of the same type within 15 minutes produces no second mail, and is still in the log.
3. The 21st alert mail of a day is not sent.
4. The mail text contains no code, token, cookie or full IP (test with sentinel strings).
5. A Resend failure (network error or non-2xx) does not fail the sign-in or any other request.
6. A customer team's event sends nothing (negative test in `api/_lib/tenancy.test.ts` style).
7. `src/lib/guide.ts` and its translations mention the alert (project rule), and `npm run verify` passes.

## Risks and open questions

- Resend free tier is 100 mails a day: the daily cap of 20 stays well under it.
- Without a verified domain Resend sends only to the address its account was opened with (already true for feedback mail).
- Open: should `apikey-create` and `access-add` mail the owner when the owner himself does them? Suggestion: skip when the actor is the owner.
- Process: per CLAUDE.md the next steps are a spike (one real mail from a test event), then a plan, then the build.

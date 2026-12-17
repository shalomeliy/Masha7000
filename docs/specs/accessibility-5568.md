# Spec: Accessibility to Israeli Standard ת"י 5568 (level AA)

Status: draft (2026-12-18), branch `claude/accessibility-5568`. Nothing in `src/` is changed yet. Build after the course presentation (2026-12-20).

## Context

- `docs/security/STANDARD.md` (LEG-2) requires ת"י 5568 part 1 (September 2023), level AA, based on WCAG 2.0, and a published accessibility statement with the coordinator's details. The control file says the statement exists (`public/accessibility.html`) but was never checked against the standard.
- Whether the owner's app is exempt (small business exemption, regulation 35ו(ז)) is a question for a lawyer, not decided here. This spec aims to meet AA regardless.

## Baseline measured 2026-12-18 (automated, signed-out pages only)

axe-core run against the live site on a 390px-wide phone, rules WCAG 2.0 A and AA plus 2.1 AA:

| Page | Violations | Detail |
|---|---|---|
| Sign-in screen (`/`) | 1 (serious) | The small text under the button ("הכניסה היא בכפוף ל...") has contrast 4.23, needs 4.5. Colour `#62748e` on `#020618`. Fix: a lighter grey (for example slate-400). |
| Accessibility statement (`/accessibility.html`) | 0 | |

What this does NOT show: every screen behind sign-in (calendar, workers, Shali, settings) was not scanned, because it needs a signed-in session. Automated tools catch roughly a third of the issues at most, so a clean scan is not compliance.

## Plan

1. **Scan the signed-in screens in CI.** Add an axe pass to the existing Playwright e2e run (fake Drive, no real account needed), one visit per main screen, failing on serious and critical findings. This is the step that gives real coverage.
2. **Fix what it finds**, starting with the sign-in contrast above.
3. **Manual checklist** (a person, with a phone): keyboard-only use of every screen, visible focus, screen reader (TalkBack or VoiceOver) on the main flows, 200% text zoom without loss, touch targets, RTL reading order, error messages that say what to fix, and Shali's voice flow having a text alternative.
4. **Update `public/accessibility.html`** with the date of the check, what was tested, known gaps, and the accessibility coordinator's details (the owner decides who).
5. **Update `docs/security/masha7000-controls.md`** (LEG-2) from "not checked" to what is actually true.

## Acceptance criteria

- Automated axe scan of every main screen: zero serious or critical findings, run in CI on each push.
- Manual checklist completed once and the result written in `docs/reviews/`.
- The statement lists the real date, scope and known gaps, and the controls file matches it.
- `src/lib/guide.ts` is updated if any visible behaviour changes (project rule), and `npm run verify` passes.

## Out of scope

A formal audit by an accredited accessibility specialist (recommended before selling to a large organisation, see the exposures table in the course spec).

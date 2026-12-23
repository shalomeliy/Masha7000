# CLAUDE.md

Reply to the user in Hebrew (masculine form), short and direct, no emojis.

## Project facts

- Project name: `SmartShift` (renamed from Masha7000 on 2026-12-22; the local folder, Vercel project and domain `masha7000.vercel.app`, Google Cloud project id `masha7000`, Cloud Run services, env vars, storage keys and the `Smart Shifts` Google calendar name keep the old name on purpose)
- Project type: **web app** for managing work shifts.
- Stack: Vite + React + TypeScript + Tailwind CSS v4, Zustand, TanStack Query, dayjs, lucide-react, Vitest. Browser-only SPA, no backend; data lives in the manager's Google Drive appDataFolder and a `Smart Shifts` Google Calendar (see `docs/input/`). Hosting target: Vercel. Dev server: port 5180 (`.claude/launch.json`).
- Verify command: `npm run verify` (lint + tests + typecheck + build). Whole-app browser checks: `npm run e2e` (Playwright, dev server on the fake Drive, port 5181; CI runs it as its own job). Weak-network timing: `node scripts/slow-network.cjs <base-url>`.
- Google OAuth Client ID goes in `.env.local` as `VITE_GOOGLE_CLIENT_ID` (gitignored; template in `.env.example`). Authorized JS origins must include `http://localhost:5180`.
- Source specs from the user: `docs/input/01-product-ux-spec.md`, `docs/input/02-technical-spec.md`.
- Performance budget: Google "Good" Core Web Vitals: LCP up to 2.5s, INP up to 200ms, CLS up to 0.1.
- Product direction: `docs/PRODUCT-DIRECTION.md`. Do not invent beyond it; ask the user.
- Security standard (2026-12-05): `docs/security/STANDARD.md` is the owner's standard for all his apps; SmartShift is its reference (`docs/security/masha7000-controls.md`). Security audits go through its controls and report with `docs/security/REPORT-TEMPLATE.md` (checked / changed / still exposed). `docs/security/CLAUDE-SNIPPET.md` is the block to paste into other projects.
- Standing goal: `docs/GOAL.md`. The voice assistant keeps learning actions until it runs almost free, calling Claude only for what is new or unclear. Read it before any voice-assistant work and measure changes against its targets.
- Server functions (2026-11-24): Vercel Hobby builds at most 12 function files; there are 5 now (`api/assistant.ts`, `api/v1.ts`, `api/signin.ts`, `api/manage.ts`, `api/forms.ts`). Route code lives in `api/_lib/routes/`; each public URL (`/api/token`, `/api/owner`, ...) is a `vercel.json` rewrite to `/api/<entry>?fn=<route>` and `api/_lib/router.ts` picks the handler. A new route: add it to an entry's `routes` and add its rewrite (`api/_lib/router.test.ts` checks both). A new entry file only when a route needs its own `maxDuration`.
- Features on/off (smart onboarding, 2026-11-24): `src/lib/features.ts` (catalog, dependencies, wizard answers), `src/lib/data/useFeatures.ts` (team's `settings.json`), `src/lib/featureRules.ts` (what "שבץ" ignores), `src/lib/featureSpeech.ts` (Shali answers "כבוי" free). A team with no `onboarding` record sees everything. A new screen or feature must say which feature gates it. Turning off only hides; never delete data.
- Shifts by hours (smart onboarding stage 2, 2026-11-24): `settings.shiftHours` per team -> `featureRules.hours`; `busyWith` and `blockingConstraints` check hours + rest only when on. Off (owner, Dolik) = the old whole-day code, byte for byte. See `src/lib/hourlyShifts.ts`, HANDOFF.
- Teams (smart onboarding part 2, 2026-11-24): `api/_lib/team.ts`. Root team = owner + `allowed`, on the owner's Drive, old keys unchanged. Approved customers = random `tm_` ids with their own Drive (`mode=team`), forms, API keys and managers under `t:<id>:*`. One email, one team (root wins). The team always comes from `requireManager` (store lookup), never from a request; only `teamKeys()` names per-team keys (`api/_lib/tenancy.test.ts` scans for it and has a negative test per route). Customers: free Shali only (no Claude, cloud voice or STT) until the owner turns on "גם Claude" for the team; nothing of theirs goes to the Claude log.
- Roles (2026-12-22): admin = owner, a customer team's owner, and every root manager NOT in the `regular` set (`KEYS.regular`; so managers from before roles stayed admins); regular = everyone the owner adds by default. `Team.isAdmin` (`api/_lib/team.ts`) -> `/api/token` answers `admin`. `api/_lib/routes/owner.ts` lets only admins in; an admin who is not the owner may only list, add (always regular) and remove regular managers; roles, voice assistant, Drive disconnect, audit and customers are the owner's. Which settings are admin-only: `src/lib/settingsRoles.ts` (one list; hides them from the screen, the search and Shali's open-screen). Regular managers still get the Drive token, so this is about settings and server routes, not about data.
- In-app guide rule: a change that adds or changes behavior updates `src/lib/guide.ts` in the same commit (and its 15 translations). `src/lib/guide.test.ts` fails when a feature has no chapter.
- Hook: `.claude/settings.json` runs `.claude/hooks/git-guard.mjs` before every shell command and blocks `git add -A`/`.`/`-u`, `stash`, `checkout`/`switch`, `restore`, `reset --hard`, `clean` in the shared PC folder (off in cloud sessions). Commit only your own files by name.
- MCP server: `mcp/server.mjs` (read) + `mcp/write.mjs` (add/change, no delete), registered in `.mcp.json`, key from the `MASHA_API_KEY` user env var. Lets Claude Code read and change the calendar through `/api/v1`. Owner's rule: every change is read back in Hebrew and written only after his explicit approval of that exact change (enforced by `changeCode`). See `docs/mcp.md`.
- Git: remote `https://github.com/shalomeliy/SmartShift`, branch `master`. Standing rule from the user: at the end of every version, commit and push to that repo.
- Commit identity (owner's rule, 2026-12-23): every commit, in every session (PC or cloud), is authored and committed as the owner, `Shalom Eliyahu <shalom.eliy@gmail.com>`, with no `Co-Authored-By` line. Set it before the first commit: `git config user.name "Shalom Eliyahu"` and `git config user.email shalom.eliy@gmail.com` (this repo only, not `--global`). Reason: Vercel Hobby does not deploy commits by other authors from a private repo. Check before pushing: `git log origin/master.. --format='%an <%ae>'`.

## Never spend the API key locally

The app's Anthropic key (`ANTHROPIC_API_KEY`, set only in Vercel) pays real money and has a small monthly cap. On 2026-11-06 a local translation run with it used up the whole month. So:

- Never use the app's key for development work: not for scripts, translations, spikes, tests or trying things out.
- The local dev server's `/api/assistant` answers with a fixed stand-in (`api/_lib/assistantMock.ts`) and never calls Anthropic, unless the owner turns on the dev-only switch on the assistant screen ("בדיקה מקומית: עוזר אמיתי", `src/dev/realAssistant.ts`). That switch is for the owner's own manual tests with the key in `.env.local` (his choice, 2026-11-07). Claude never turns it on, never sends its header (`X-Dev-Real-Assistant`), and tests the assistant only on the stand-in.
- Every paid call goes through `api/_lib/spendGuard.ts`: refused unless running on Vercel (`VERCEL=1`). Any new code that calls Anthropic must check it first. Do not weaken or bypass it.
- No script calls the API for development work. Translations of new texts are written by Claude in the session (see HANDOFF "app languages").

## Project skills

Base skills (inherited from the template): `architecture-plan`, `ce-compound`, `ce-compound-refresh`, `ce-debug`, `ce-simplify-code`, `drop-generic-design`, `feature-spike`, `loop-engineering`, `rtl-chat`, `ui-ux-review`, `write-feature-spec`, and the agents `architecture-expert`, `change-reviewer`, `design-expert`, `product-expert`, `qa-expert`, `security-expert`.

Skills added for this project only:

- `free-commands`: teach the voice assistant to do one more kind of request free, learned from what Claude did (voice assistant only: `src/lib/freeCommands.ts` + `src/lib/free/`, `src/pages/Voice.tsx`).

### Adding a skill or agent to this project

Before calling it done:

1. Fill it with this project's real values from "Project facts". No `TBD` left where a value is known.
2. If it only applies to part of the project, say so in its `description`.
3. Point any file paths it writes at the folders in "Where outputs go"; add a row if it needs a new one.
4. Add it to the list above and a row to "Skill routing" (or "Agents").
5. If it references skills that are not installed, add them to the substitutes table.

**Check at the start of every session:** list `.claude/skills/` and `.claude/agents/`. Anything not in the base set or the project list above was added without registration. Run steps 1 to 5 on it and tell the user what was registered.

## Where outputs go

| Output | Path | Written by |
|---|---|---|
| Feature spec | `docs/specs/<feature>.md` | `write-feature-spec` |
| Spike code (throwaway) | `spikes/<feature>/` | `feature-spike` |
| Spike result and verdict | `docs/spikes/<feature>.md` | `feature-spike` |
| Implementation plan | `docs/plans/<feature>-PLAN.md` | `architecture-plan` |
| Solved-problem learnings | `docs/solutions/` | `ce-compound` |
| Code scans (bugs, security, speed) | `docs/reviews/<date>-code-scan.md` | main session |
| Usage and savings reports | `docs/reports/<date>-<topic>.md` | main session |

## Skill routing: which skill when

| Situation | Use | Not |
|---|---|---|
| New feature or vague request | `write-feature-spec` | jumping to code |
| Spec approved, new capability | `feature-spike` (small experiment first) | building the full feature on an untested idea |
| Spike verdict GO, need a technical plan | `architecture-plan` | re-opening product decisions |
| Plan approved, build it | `loop-engineering` | building without an approved plan |
| Any frontend work (spec, build, review) | `ui-ux-review` + `drop-generic-design` (via `design-expert`) | decorative polish first |
| Bug, failing test, slow behavior | `ce-debug` | guessing fixes |
| Fix verified and the reasoning is non-obvious | `ce-compound` | documenting routine fixes |
| Feature built and tests pass, code feels messy | `ce-simplify-code` | changing behavior while cleaning |
| `docs/solutions/` may be stale or duplicated | `ce-compound-refresh` | editing product code |
| User asks for RTL widgets in Cowork | `rtl-chat` | turning it on just because text is Hebrew |
| A voice action still goes to Claude (costs money), or the user wants another action free | `free-commands` | sending more to the model, or testing with the real key |

Small, clear changes (typo, one-line copy edit, a config value) skip the pipeline. The pipeline is for features.

## Rule: spike before building

The user builds many capabilities from scratch. Before writing the full code of any new capability, always write a small experiment first (`feature-spike`): minimal code that tests the riskiest assumption and shows whether the feature is feasible and worth developing. Only after a GO verdict and the user's approval, plan and build the full capability. Skip only for small, clear changes, or when every part is already proven in this project (say so).

## Feature pipeline

```
write-feature-spec  ->  [user approves spec]
  fan-out: product-expert, architecture-expert, design-expert, qa-expert
           (+ security-expert only on a trust-boundary trigger)
feature-spike       ->  small experiment, verdict GO | CHANGE | NO-GO  ->  [user decides]
architecture-plan   ->  [user approves plan]
loop-engineering    ->  build / check / repair, max 3 cycles
  change-reviewer   ->  PASS | REPAIR | REPLAN | HUMAN DECISION
ce-compound         ->  only if the work taught something non-obvious
```

Bugs found during `loop-engineering` go to `ce-debug`, then back into the loop.

## Agents

| Agent | Called by | Preloaded skills |
|---|---|---|
| `product-expert` | `write-feature-spec` | none |
| `architecture-expert` | `write-feature-spec` | `architecture-plan` |
| `design-expert` | `write-feature-spec`, frontend reviews | `ui-ux-review`, `drop-generic-design` |
| `qa-expert` | `write-feature-spec`, acceptance criteria | none |
| `security-expert` | trust-boundary changes only | none |
| `change-reviewer` | `loop-engineering`, after every build | none |

All agents are read-only. Only the main session edits files.

## compound-engineering skills

`ce-debug`, `ce-compound`, `ce-simplify-code` and `ce-compound-refresh` come from the compound-engineering plugin (EveryInc). They are **copied into `.claude/skills/` on purpose**, because the plugin was not active in the user's Claude Code and a copy travels with the template. Do not also install the full plugin in the same project: that shows each skill twice.

To refresh the copies from a newer plugin version, copy the four folders from `$HOME\.claude\plugins\cache\compound-engineering-plugin` over the ones here.

The plugin also ships skills that overlap this template's own pipeline. For features, use the template's pipeline above, not these:

| Plugin skill | Use instead |
|---|---|
| `ce-brainstorm` | `write-feature-spec` |
| `ce-plan` | `architecture-plan` |
| `ce-work`, `lfg` | `loop-engineering` |
| `ce-code-review` | `change-reviewer` agent |

Git and PR skills (`ce-commit`, `ce-commit-push-pr`, `ce-babysit-pr`, `ce-resolve-pr-feedback`) run only when the user asks and the folder is a git repository.

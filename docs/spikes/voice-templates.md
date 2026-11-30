# Spike: template layer 1 (values anywhere, corrections, start time), 2026-11-30

Spec: `docs/specs/voice-templates.md`. Owner's choices (2026-11-30): option A (three layers, new action types written in code one by one, learning fills words), and a new optional "start time" field on a job.

## Riskiest assumption

A pass in front of the free path can read corrections inside one sentence ("מחר, לא, אתה יודע מה, מחרתיים"), a start time, label words and filler, and hand the existing free path a clean sentence, **with zero wrong actions** and without breaking what already works.

## What was built (throwaway)

`spikes/templates/normalize.ts`: `normalize(text, data, learned, now)` returns a clean sentence plus `startTime`, or "Claude".

- Filler ("תקשיב", "אנחנו", "יש לי", "את זה"), a verb with ש ("שתפתח"), "למחר"/"להיום".
- Dates with a month ("ב-7 לדצמבר", "2 ל-12"); "יום שני מטפסים" read as day job + 2 climbers when a count word follows.
- "אני צריך ... עבודה" with no verb = open a job.
- Corrections: marker words (לא, בעצם, רגע, סליחה, טעיתי, "אתה יודע מה"), then the shortest run that is exactly one value; the nearest earlier value of the same kind is dropped. A marker with no value after it ("לא יודע", "לא חולה") = Claude.
- Two different dates, places or kinds with no correction between them = Claude.
- Start time: "בשעה 7", "ב-7", "בשבע בערב" (19:00), "ב-7 בבוקר"; not "ב-7 לדצמבר". Two different times = Claude.
- Labels: "מהות העבודה (זה)", "המיקום (של העבודה) זה X" (X read as a place).

Run: `SENTENCES="$(cat spikes/templates/sentences.txt)" npx vitest run spikes/templates/probe.test.ts --silent=false --reporter=verbose`. `regress.test.ts` runs the whole existing free-commands suite with the pass in front of `handleFree`.

## Result

30 sentences: real ones from the Claude log (names and places as in the log), the owner's example, corrections of every kind, and sentences that must still go to Claude.

| | Today | With the pass |
|---|---|---|
| Done free (proposal) | 4 | **14** |
| Free question for a missing detail | 1 | 4 |
| "Which one?" (two workers close) | 0 | 1 |
| To Claude | 25 | 11 |
| **Wrong action** | **2** | **0** |

The existing suite: 70 of 70 pass with the pass in front.

The owner's example "אני צריך את זה מחר, לא, אתה יודע מה, מחרתיים, עבודה בערד בשעה 7, ביום, עם 2 טפסנים" -> free: מחרתיים (2.12), יום, ערד, 2 טפסנים, start 07:00.

Two wrong actions found in today's code (fix them in the build):

1. "תפתח עבודה בחולון לילה, רגע, יום, שני מטפסים, מחר" -> today: night, description "רגע", 1 climber ("יום שני" read as Monday).
2. "...בשבע בערב..." -> today: description "בשבע בערב".

Still to Claude, as it should for now: a named worker in a new job (layer 2, "assign a named worker"), moving an existing job (layer 2, "move a job"), a constraint, questions ("מי פנוי"), "לא חולה, תבטל", unknown count words ("שתי אנטנות"), "בנהלל 33" (place + number not in the list).

## Verdict: GO

Layer 1 works as a pass with no wrong actions on this set and no regressions. In the build:

- Move it into `freeCommands.ts` (not a pass in front of it): `find` reports every value with its position, so corrections and conflicts use one reading instead of re-running `find` on windows.
- The count-word list (`countWord`) comes from the certifications and learned aliases, not a fixed list.
- `startTime` on `ShiftRecord` / pending jobs (optional), shown in the read-back, the job card and the calendar; Claude's prompt gets the same field.
- `splitFree` stops sending every "לא/רגע" sentence to Claude whole: corrections are resolved first.
- Then layer 2 (move a job, a named worker in a job), then layer 3 (labels and filler learned from confirmed Claude turns).

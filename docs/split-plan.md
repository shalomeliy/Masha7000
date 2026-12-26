# תוכנית פיצול: `src/lib/freeCommands.ts`

תאריך: 2026-12-12. מצב: **אושר ובוצע בדרך ב**, בענף `refactor/split-free-commands`.

## למה דווקא הקובץ הזה

`freeCommands.ts` הוא 1,330 שורות, בערך 37,800 טוקנים. כלי הקריאה נעצר ב-25,000, אז אי אפשר לקרוא אותו בבת אחת.

- `Voice.tsx` (1,151 שורות) ו-`WorkersSection.tsx` (1,159) נקראים בבת אחת. `Voice.tsx` מסובך, אבל פיצול שלו דורש לכתוב מחדש את המצב של המסך, וזה לא "רק להזיז". לא בתוכנית.
- `freeCommands.test.ts` גדול מדי גם הוא, אבל הוא קובץ בדיקות. נשאר כמו שהוא, וכך הוא גם מוכיח שההתנהגות לא השתנתה.

## מצב התחלתי (נמדד היום)

- בדיקות: 978 עוברות, 15 מדולגות, 88 קבצים.
- מעגלי ייבוא (`npx madge --circular`): **22**. שלושה מהם נוגעים בקובץ: עם `freeDates.ts`, עם `freeEdits.ts` ועם `voiceNormalize.ts`.
- בקובץ: 104 הגדרות, 40 מהן מיוצאות. אין `export default`. אין מצב משותף שמשתנה (`let` ברמת הקובץ), לכן אין צורך בקובץ מצב (כלל 6). מונה השימוש נשמר ב-`localStorage`.
- בדיקות שקוראות קבצי `src` כטקסט או סופרות אותם: **אין**. `i18n.test` קורא רק קבצי תרגום, `tenancy.test` ו-`functionCount.test` סורקים רק את `api/`. בשלב 0 אין מה לתקן.

## ההחלטה שצריך ממך: מעגלי הייבוא

`freeDates.ts`, `freeEdits.ts` ו-`voiceNormalize.ts` מייבאים מ-`freeCommands.ts`, והוא מייבא מהם.

- **דרך ב (מומלץ):** לשנות בשלושת הקבצים רק את שורות ה-`import`, כך שיפנו ישר לקבצים החדשים. התוצאה: 19 מעגלים במקום 22, ואף מעגל חדש.
- **דרך א:** לא לגעת בהם. אז הקבצים החדשים נכנסים בעצמם למעגלים דרך הקובץ הראשי, וזה נוגד את כלל 5.

`Voice.tsx`, הבדיקות ו-`spikes/` לא משתנים בשתי הדרכים. שאר התוכנית כתובה לפי דרך ב.

## הקבצים החדשים (`src/lib/free/`)

כל קובץ מייבא רק מקבצים שמופיעים מעליו בטבלה (או מקוד שכבר קיים מחוץ לתיקייה).

| # | קובץ | מה נכנס אליו (לפי שם) |
|---|---|---|
| 1 | `words.ts` | `DAYS` `NUMBERS` `JOB_VERBS` `NEW_WORDS` `NOT_DESCRIPTION` `WORK_START` `OTHER_JOB` `FILLER` `NOT_NAMES` `COMMON` `ASSIGN` `iso` `plus` `words` `bare` `FINAL` `singular` `dayText` `isValue` `said` `clean` `WORKER_VERBS` `PHONE` `NOT_CREW` `MOVE` `CORRECTION` |
| 2 | `types.ts` | `JobField` `PendingJob` `Local` `PendingCar` `PendingWho` `Learned` |
| 3 | `jobFields.ts` | `QUESTIONS` `missingOf` |
| 4 | `find.ts` | `PART_NAMES` `SAME_CERT` `ANY_WORKER` `partOfLonger` `Found` `find` |
| 5 | `learn.ts` | `exampleAction` `learn` `slotWords` `fillerOk` `reader` |
| 6 | `answers.ts` | `SCREENS` `SCREEN_NAME` `BUTTONS` `fixed` `DAILY_REPORT` `whoSick` `whoWorks` |
| 7 | `carAnswer.ts` | `CarAnswer` `isCar` `carAnswer` |
| 8 | `jobs.ts` | `TOWN_FIRST` `carLine` `jobProposal` `jobSaid` `isJobWord` `learnedJob` `OPEN_WORDS` `OPEN_CORE` `isOpenAnswer` `continueJob` |
| 9 | `sick.ts` | `sickPlan` `sickWho` `nearWorkers` `learnedSick` |
| 10 | `newWorker.ts` | `WORKER_WORDS` `newWorkerPlan` `newWorker` |
| 11 | `move.ts` | `MOVE_OK` `moveJob` |
| 12 | `carEdits.ts` | `CAR_VERBS` `CAR_JOB` `CAR_FIX` `carWordOk` `carEdit` `carToJob` `carFix` `carFixed` |
| 13 | `handle.ts` | `handleFree` |
| 14 | `followUps.ts` | `continueWho` `pickedOption` `continueCar` |
| 15 | `split.ts` | `CHUNKS` `JOINERS` `STARTS` `segments` `Split` `knownPart` `splitFree` `ASK_END` `joinSummaries` `mergeProposals` `knownResult` `claudePart` |
| 16 | `whyNot.ts` | `whyNotFree` `whyNotFreeText` |
| 17 | `usage.ts` | `USAGE_KEY` `Usage` `usage` `countTurn` |

הקובץ הגדול ביותר אחרי הפיצול צפוי להיות בערך 200 שורות (`find.ts`, `jobs.ts`).

`freeCommands.ts` נשאר, ומכיל רק את הערת הפתיחה ושורות `export { ... } from` ו-`export type { ... } from` עם 40 השמות בדיוק. לא `export *`, כי כלים פנימיים שיקבלו `export` כדי לעבור בין קבצים היו נחשפים החוצה.

## כללי ביצוע

- רק הזזה. השינוי היחיד בתוך קוד שזז: הוספת `export` לפי הצורך, ושורות `import`.
- ההערות זזות מילה במילה, יחד עם ההגדרה או הכותרת שלהן.
- ענף חדש `refactor/split-free-commands` בתיקיית עבודה נפרדת (`git worktree`), כדי לא להפריע לתיקייה הראשית, שיש בה כרגע קבצים שלא נשמרו (`keptState.ts` והבדיקה שלו, ושני קבצי טקסט מקומיים). לא נוגעים בהם.
- קובץ אחד בכל commit, לפי הסדר בטבלה.

### בדיקה אחרי כל commit (עוצרים בכשל הראשון)

1. `npm run verify` (lint, בדיקות, בדיקת טיפוסים, בנייה).
2. סקריפט השוואה זמני (לא נשמר בפרויקט), שמוכיח לפי שם:
   - כל אחת מ-104 ההגדרות קיימת בדיוק פעם אחת.
   - הגוף שלה וההערות שלה זהים אות באות למקור, חוץ מ-`export`.
   - רשימת 40 הייצואים של `freeCommands.ts` זהה.
3. `madge`: כל מעגל ברשימה החדשה כבר היה ברשימת הבסיס. אחרי commit 4 נשארים בדיוק 19.

בדרך ב, שורות ה-`import` בשלושת הקבצים עוברות באותו commit שבו הסמל שלהן זז.

### בסוף

- `npm run e2e`, ובדיקת העשן למטה.
- סוקר נפרד ("בודק שינויים") עובר על כל ההבדל.
- עדכון ההפניות לקובץ ב-`.claude/skills/free-commands/SKILL.md`, ב-`CLAUDE.md` וב-`HANDOFF.md` (טקסט בלבד, commit נפרד).
- push לענף. **לפני מיזוג ל-`master` אשאל**, כי מיזוג מעלה את האתר החי.

## בדיקת עשן ידנית (לפני ואחרי)

פעם אחת, בקונסול של הדפדפן ב-`http://localhost:5180`:

```
localStorage.setItem('dev.mockDrive','1'); location.reload()
```

אחר כך במסך של Shali, "הקלדה", ולוודא שהעוזר במצב "תשובת דמה (חינם)". בסוף כל שורה לוחצים "ביטול" אם יש.

| # | להקליד | מה אמור לקרות |
|---|---|---|
| 1 | פתח את היומן | היומן נפתח |
| 2 | מי עובד מחר | תשובה על עבודות מחר |
| 3 | תפתח עבודה מחר באילת | שואל איזו עבודה. להקליד "לילה" ומקבלים "לאשר, או שיש עוד תיקון?" |
| 4 | יוסי חולה | הצעה: יוסי כהן חולה |
| 5 | תוסיף עובד חדש משה כהן 050-1234567 | הצעה: עובד חדש עם הטלפון |
| 6 | פתח את ההגדרות | ההגדרות נפתחות |

**סימן שמשהו שבור:** שורה מהטבלה עולה במונה "דרך Claude (בתשלום)" במקום "בחינם", או שהמסך נשאר ריק.

את התשובות "לפני" אשמור, ו"אחרי" חייבות להיות זהות.

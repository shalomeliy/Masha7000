# תוכנית בנייה: שלב 3, השרת והמחברת עוברים לתל אביב

2026-11-30. מחכה לאישור הבעלים.
מקורות: `docs/specs/israel-hosting-migration-PLAN.md` (שלב 3), `docs/specs/israel-region.md` (סעיף 1), ניסוי `docs/spikes/firestore-kv.md` (GO).

## במשפט אחד

בונים עותק של השרת שרץ ב-Cloud Run בתל אביב, עם המחברת (kv) ב-Firestore בתל אביב, על כתובת `*.run.app` משלו.
Vercel נשאר האתר האמיתי של כולם עד שלב 4. אף משתמש לא מרגיש כלום בשלב הזה.

## 1. מה יש היום

- `api/assistant.ts`, `signin.ts`, `manage.ts`, `forms.ts`, `v1.ts`: כל אחד מייצא `GET/POST/DELETE` של `Request -> Response` (רובם דרך `api/_lib/router.ts`).
- `vercel.json`: 12 הפניות (rewrites) מכתובת ציבורית ל-`/api/<entry>?fn=<route>`, הפניית SPA ל-`index.html`, וכותרות אבטחה (CSP, HSTS ועוד). `maxDuration` 60 שניות ל-assistant (זרם תשובה).
- `api/_lib/kv.ts`: Upstash דרך REST, או Redis רגיל. הבדיקות (`server.test.ts`, `tenancy.test.ts`) מזייפות את Upstash דרך `fetch`.
- תלויות ב-Vercel בקוד:
  - `spendGuard.ts`: קריאה בתשלום רק כש-`VERCEL=1`. גם `assistant.ts:335` בודק `onVercel()`.
  - `http.ts` `clientIp`: סומך על `x-real-ip` ש-Vercel כותב. ב-Cloud Run כל אחד יכול לשלוח את הכותרת הזו, אז מגבלות הקצב היו נעקפות. **חובה לתקן לפני שעולים.**
  - `vertex.ts`: כניסה בלי מפתח דרך טוקן OIDC של Vercel. ב-Cloud Run יש דרך פשוטה יותר: שרת המטא-דאטה של גוגל נותן טוקן לחשבון השירות של השירות עצמו.
  - `env.ts`: ברירת המחדל של `APP_ORIGIN` היא `https://masha7000.vercel.app`.
- אין משימות מתוזמנות (cron) בשרת.

## 2. הפרוסה הדקה (קודם כל זה עובד מקצה לקצה)

שרת Node אחד ב-Cloud Run: מגיש את `dist/` עם אותן כותרות, מריץ את אותם handlers, והמחברת שלו ב-Firestore.
הבדיקה הראשונה מקצה לקצה: כניסה עם Google + קוד 2FA בכתובת ה-`run.app`, ופתיחת הלוח.

## 3. קבצים

| קובץ | מה משתנה |
|---|---|
| `api/_lib/kvFirestore.ts` (חדש) | אותן פעולות כמו `kv.ts`, לפי הניסוי: מחרוזות ומונים במסמך אחד, קבוצות ורשימות כמסמך לכל פריט, `claim/setNew` עם `create()`, מונים עם `increment()` |
| `api/_lib/kv.ts` | בוחר מנוע: `KV_BACKEND=firestore` (+ `FIRESTORE_DB`) -> Firestore, אחרת Upstash כמו היום. בלי שינוי בממשק פרט ל-`incr`/`incrBy` שמקבלים גם תפוגה |
| `api/_lib/rate.ts`, `budget.ts`, `stt.ts`, `tts.ts` | מעבירים את התפוגה בתוך `incr`/`incrBy` (במקום `expire` נפרד אחרי `n === 1`) |
| `api/_lib/spendGuard.ts` | `onVercel()` הופך ל-`onTrustedHost()`: Vercel, או Cloud Run (`K_SERVICE` + `K_REVISION` + `MASHA_HOST=cloudrun`). מקומית נשאר חסום. לא מוחלש |
| `api/_lib/http.ts` | `clientIp` לפי המארח: ב-Vercel כמו היום; ב-Cloud Run הכתובת **האחרונה** ב-`x-forwarded-for` (את זו גוגל כותב, את הראשונות הלקוח יכול לזייף), ומתעלמים מ-`x-real-ip` |
| `api/_lib/vertex.ts` | מצב שלישי: ב-Cloud Run טוקן משרת המטא-דאטה. שני המצבים הקיימים לא משתנים |
| `api/_lib/env.ts` | אין שינוי. `APP_ORIGIN` נקבע במשתנה של Cloud Run |
| `server/index.ts` (חדש) | שרת `node:http`: קורא את `vercel.json` (מקור אמת אחד) להפניות ולכותרות, ממיר בקשת Node ל-`Request`, מזרים את ה-`Response` (גם זרם), מגיש `dist/` והפניית SPA, מגביל גוף בקשה, עונה `/healthz` |
| `Dockerfile` (חדש) | בונה את האתר ואת השרת, מריץ Node 24, משתמש לא-root |
| `.github/workflows/deploy-cloudrun.yml` (חדש) | אחרי `verify` ירוק על master: בונה ופורס ל-Cloud Run, נכנס לגוגל דרך GitHub OIDC (בלי מפתח קבוע, כמו ב-Vercel) |
| `scripts/migrate-kv.mjs` (חדש) | העתקה חד-פעמית מ-Upstash ל-Firestore. רץ כ-Cloud Run Job, כך שהסודות לא עוברים בצ'אט ולא במסך. מצב `--dry-run` שרק סופר. לא מעתיק סשנים (`sess:*`, `sessions:*`) ולא מונים זמניים (`rl:*`). קורא בלבד מ-Upstash |
| `api/_lib/functionCount.test.ts` | נשאר כל עוד Vercel חי (עד שלב 4) |
| `src/lib/guide.ts` | אין שינוי התנהגות למשתמש, אז אין פרק חדש |

ספרייה חדשה אחת: `@google-cloud/firestore` (רשמית של גוגל, נבדקה בניסוי). Redis לא יכול לרוץ בתל אביב בלי שרת משלנו.

## 4. כשלים

- Firestore לא זמין: אותה התנהגות כמו Upstash לא זמין היום (שגיאה 500, האפליקציה מציגה "השרת לא זמין"). אין נפילה שקטה למחברת אחרת, כדי שלא יהיו שני מקורות אמת.
- תפוגה נבדקת בקוד; מדיניות TTL של Firestore על השדה `exp` מנקה ישנים (באיחור עד 24 שעות, לא משנה נכונות).
- טוקן Vertex נכשל: הקול נופל ל-AI Studio ואז Chirp, כמו היום.

## 5. מצב המסך

אין שינוי במסכים. הדפדפן מדבר עם אותו מקור שממנו נטען, אז ב-`run.app` הוא מדבר עם תל אביב, וב-Vercel עם Vercel.

## 6. בדיקות (הזולה שמספיקה)

- `kvFirestore.test.ts`: אותן בדיקות חוזה כמו בניסוי (16), מול fake בזיכרון. בדיקה מול המדמה המקומי רצה רק כשהוא זמין, ו-CI מדלג.
- הרצת `server.test.ts` ו-`tenancy.test.ts` פעם נוספת עם המנוע החדש (fake), כדי שכל מסלול ייבדק על שני המנועים.
- `spendGuard.test.ts`: מקומית חסום; `K_SERVICE` בלי `MASHA_HOST` חסום; Cloud Run מלא מותר.
- `http.test.ts`: ב-Cloud Run `x-real-ip` מזויף ו-`x-forwarded-for` מזויף בתחילתו לא משנים את הכתובת.
- `server/index.test.ts`: כל הפניה ב-`vercel.json` מגיעה ל-handler הנכון; הכותרות זהות; SPA; זרם של assistant עובר בחלקים; גוף גדול נדחה.
- אחרי פריסה: `scripts/slow-network.cjs` על כתובת ה-`run.app`, ובדיקה ידנית שלך (סעיף 8).

## 7. סיכונים, חזרה אחורה, ומה לא בשלב הזה

- **סיכון:** התחלה קרה (שרת ישן) מוסיפה 1-2 שניות לבקשה הראשונה. ראה החלטה למטה.
- **סיכון:** הגבלת עלות: `max-instances=3`, תקציב התראה ב-Google Cloud.
- **חזרה אחורה:** Vercel ו-Upstash לא נגעים בכלל בשלב 3. מוחקים את שירות Cloud Run וזהו. ההעתקה רק קוראת מ-Upstash.
- **לא בשלב הזה:** דומיין והעברת המשתמשים (שלב 4, כולל העתקה אחרונה רגע לפני המעבר), המשמרות (שלב 6), Claude דרך Vertex (מחכה למכסה), כיבוי Vercel.

## החלטה אחת שלך (לפני צעד 6)

**שרת שתמיד ער?** לא = חינם, והבקשה הראשונה אחרי שקט איטית בשנייה-שתיים. כן = כ-10$ לחודש, תמיד מהיר.
ההמלצה: **לא** בשלב 3 (רק אתה משתמש בכתובת החדשה), ולהחליט שוב בשלב 4.

## 8. סדר הבנייה

1. `kvFirestore.ts` + בחירת מנוע ב-`kv.ts` + תפוגה בתוך `incr`. בדיקה: `npm run verify`.
2. `spendGuard` ו-`clientIp` לפי מארח. בדיקה: הבדיקות החדשות + `npm run verify`.
3. `server/index.ts`. בדיקה: הבדיקות שלו + הרצה מקומית על המדמה, כניסה ופתיחת לוח בדפדפן.
4. מצב מטא-דאטה ב-`vertex.ts`. בדיקה: בדיקת יחידה עם fetch מזויף.
5. `Dockerfile` + בנייה מקומית של התמונה. בדיקה: התמונה עולה ועונה ל-`/healthz`.
6. **[ידיים שלך, פקודות מוכנות ל-Cloud Shell]:** מסד Firestore בתל אביב, חשבון שירות לשרת (Firestore + Vertex בלבד), סודות ב-Secret Manager (אתה מדביק ערכים, אני נותן רק שמות), חיבור GitHub OIDC.
   שמות הסודות: `GOOGLE_CLIENT_SECRET`, `SESSION_KEY`, `SESSION_KEY_PREVIOUS`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_TTS_API_KEY`, `OPENAI_API_KEY`, `RESEND_API_KEY`, `CLAUDE_LOG_TOKEN`, `ISRAEL_STT_TOKEN`.
7. `deploy-cloudrun.yml` + פריסה ראשונה. בדיקה: `/healthz` בתל אביב, כותרות האבטחה, `slow-network`.
8. **[ידיים שלך]:** להוסיף ב-Google OAuth את כתובת ה-`run.app` ואת ה-callback שלה.
9. `migrate-kv.mjs` כ-Job: קודם `--dry-run` (כמה מפתחות מכל סוג), אחר כך העתקה. בדיקה: המספרים תואמים.
10. בדיקה שלך בכתובת החדשה: כניסה עם 2FA, לוח, טופס אילוצים, Shali (קול ושמיעה). Vercel ממשיך כרגיל.

הערכה: כ-7 ימי עבודה שלי, ועוד בערך שעה שלך בצעדים 6 ו-8.

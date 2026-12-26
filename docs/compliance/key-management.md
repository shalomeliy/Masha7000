# ניהול מפתחות והצפנה

טיוטה 0.1, 2026-11-13 (A.8.24, ISO 27017:2015 CLD.10.1.1 הנחיות). **מאושר: ______**

## מה מוצפן ואיך

| מה | איך | איפה בקוד |
|---|---|---|
| תעבורה | HTTPS בלבד; HSTS שנתיים עם preload; `upgrade-insecure-requests` | `vercel.json` |
| עוגיות כניסה, טוקן Drive, סודות TOTP, טפסים, יומנים בשרת | AES-256-GCM, IV אקראי של 12 בתים לכל ערך, תגית אימות | `api/_lib/crypto.ts` |
| טלפון ות"ז של מצטרפים, קודי גיבוי | SHA-256 עם `SESSION_KEY` כ"מלח" | `api/_lib/routes/join.ts`, `api/_lib/routes/mfa.ts` |
| מפתחות API חיצוניים | רק SHA-256 של המפתח נשמר; המפתח עצמו מוצג פעם אחת | `api/_lib/apiKeys.ts` |
| מנוחה אצל הספקים | Upstash, Google, Vercel מצפינים דיסקים | (הספק) |

## המפתחות

| מפתח | מה הוא פותח | איפה | מי יוצר | מתי מחליפים |
|---|---|---|---|---|
| `SESSION_KEY` (32 בתים, base64) | כל מה שמוצפן בשרת | Vercel, Production בלבד | המפעיל | בחשד לדליפה; ומומלץ פעם בשנתיים |
| `GOOGLE_CLIENT_SECRET` | החלפת קוד OAuth בטוקן | Vercel | Google Cloud Console | בחשד לדליפה |
| `KV_REST_API_TOKEN` / `REDIS_URL` | המאגר | Vercel (Upstash מוסיף) | Upstash | בחשד לדליפה |
| `ANTHROPIC_API_KEY` | עוזר קולי, כסף | Vercel בלבד | console.anthropic.com | בחשד לדליפה; תקרה חודשית בחשבון |
| `RESEND_API_KEY`, `CLAUDE_LOG_TOKEN` | מיילים; יומן Claude | Vercel | | בחשד לדליפה |

כללים: מפתח לא נכנס לקוד, ל-git, ליומן, לדיווח שגיאה או לצ'אט. `.env.local` במחשב הפיתוח מוחרג מ-git. יצירת `SESSION_KEY` רק עם מחולל אקראי קריפטוגרפי.

## איך מחליפים את `SESSION_KEY` בלי לנתק את כולם

החל מ-2026-11-13 השרת יודע לפתוח ערכים ישנים במפתח הקודם (`SESSION_KEY_PREVIOUS`), ומצפין כל ערך חדש במפתח החדש.

1. ליצור מפתח חדש במחשב:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
2. ב-Vercel ← Settings ← Environment Variables (Production): להעתיק את הערך הנוכחי של `SESSION_KEY` למשתנה חדש בשם `SESSION_KEY_PREVIOUS`.
3. לשים את המפתח החדש ב-`SESSION_KEY`.
4. Redeploy. מעכשיו: כניסות, אימות דו-שלבי, קודי גיבוי וחיבור Drive ממשיכים לעבוד. כל ערך שנשמר מחדש מוצפן במפתח החדש (טוקן Drive מוצפן מחדש בבקשה הראשונה).
5. אחרי 180 יום (משך כניסה מקסימלי) למחוק את `SESSION_KEY_PREVIOUS` ולעשות Redeploy.
6. לרשום ב"יומן הבקרה" (`isms-scope.md`): תאריך, סיבה.

**מה לא עובר את ההחלפה:** hash של טלפון ות"ז בטופס ההצטרפות (בדיקת כפילות) מחושב עם המפתח החדש, כך שמצטרף שנרשם לפני ההחלפה ונרשם שוב לא יזוהה ככפילות. השפעה זניחה.

**אם המפתח דלף:** לא לחכות 180 יום. להחליף לפי השלבים, ובשלב 5 למחוק את `SESSION_KEY_PREVIOUS` מיד. כולם יתבקשו להתחבר מחדש ולהגדיר אימות מחדש, והבעלים יחבר Drive מחדש. זה המחיר של מפתח שדלף. לטפל כאירוע לפי `incident-response.md`.

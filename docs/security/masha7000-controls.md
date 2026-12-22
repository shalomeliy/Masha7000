# SmartShift: מה כבר בנוי ומה כבר נבדק

מצב 2026-12-05, אחרי בדיקת האבטחה של היום. כל שורה נבדקה מול הקוד בענף `master`.
המספר בעמודה "בקרה" הוא מספר הבקרה ב-[STANDARD.md](STANDARD.md), כדי שאפשר יהיה להשוות אפליקציות.

מקרא: ✓ קיים ונבדק · ◐ חלקי · ✗ חסר

---

## חלק 1: אמצעי האבטחה שבנויים בקוד

### כניסה וזהות

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| AUTH-1 | אין סיסמאות בכלל: הכניסה דרך Google בלבד (OAuth + PKCE). אין מה לגנוב או לפצח | `api/_lib/google.ts`, `api/_lib/routes/auth-start.ts`, `auth-callback.ts` | ✓ |
| AUTH-2 | אימות דו-שלבי (TOTP) חובה לכל מנהל. עד שמקלידים קוד, החיבור מגיע רק ל-`/api/mfa` ולשום דבר אחר | `api/_lib/totp.ts`, `api/_lib/routes/mfa.ts`, `api/_lib/session.ts` `requireManager` | ✓ |
| AUTH-3 | הגבלת ניסיונות על הקוד: לכל כתובת, לכל מייל, ולכל יום; כל חסימה נרשמת ביומן | `api/_lib/rate.ts` (`mfaIp`, `mfaEmail`, `mfaEmailDay`, `signIn`) | ✓ |
| AUTH-4 | רק מייל שגוגל אימת מתקבל | `api/_lib/google.ts` | ✓ |
| AUTH-5 | קודי גיבוי לאימות נשמרים רק כ-hash, כל קוד פעם אחת | `api/_lib/routes/mfa.ts` (`recoveryHash`) | ✓ |
| AUTH-6 | חיבור Drive מחדש דורש קוד אימות (מי שגנב רק את סיסמת הגוגל לא מספיק) | `api/_lib/routes/auth-callback.ts` | ✓ |

### חיבורים (Sessions)

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| SESS-1 | עוגייה מסוג `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, תוכן מוצפן | `api/_lib/http.ts`, `api/_lib/session.ts` | ✓ |
| SESS-2 | החיבור נשמר בשרת ואפשר לבטל אותו; תוקף 180 יום | `api/_lib/session.ts` (`SESSION_DAYS` ב-`http.ts`) | ✓ |
| SESS-3 | הסרת מנהל מוחקת את החיבורים והאימות שלו; יציאה ומחיקת חשבון | `api/_lib/routes/owner.ts`, `logout.ts`, `deleteAccount.ts` | ✓ |

### הרשאות וניהול

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| ACC-1 | כל endpoint של מנהל מתחיל ב-`requireManager()` בשרת | `api/_lib/session.ts`, כל קובץ ב-`api/_lib/routes/` | ✓ |
| ACC-2 | הצוות (Tenant) נלקח תמיד מהחיבור, אף פעם מהבקשה. בדיקה אוטומטית סורקת את כל הנתיבים, ויש בדיקה שלילית לכל נתיב | `api/_lib/team.ts` `teamKeys()`, `api/_lib/tenancy.test.ts` | ✓ |
| ACC-3 | פעולות הבעלים נבדקות בשרת (`isOwner`), וכל פעולה נרשמת ביומן | `api/_lib/routes/owner.ts`, `api/_lib/audit.ts` | ✓ |
| ACC-4 | הרשאות מינימליות מגוגל: `drive.appdata`, `calendar.app.created` (רק קבצים שהאפליקציה עצמה יצרה) | `api/_lib/google.ts` | ✓ |
| ACC-5 | שרת MCP לשינויים: כל שינוי מוקרא ונכתב רק אחרי אישור מפורש של הבעלים (`changeCode`), אין מחיקה | `mcp/write.mjs`, `docs/mcp.md` | ✓ |

### סודות ומפתחות

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| SEC-1 | סודות רק במשתני סביבה בשרת (Vercel / Cloud Run). `.env.local` לא נכנס ל-git | `api/_lib/env.ts`, `.gitignore`, `.env.example` | ✓ |
| SEC-2 | מפתחות API לגורמים חיצוניים: אקראיים, נשמרים רק כ-SHA-256, קריאה או כתיבה, לכל צוות בנפרד, ניתנים לביטול | `api/_lib/apiKeys.ts`, `apiKeysRoute.ts` | ✓ |
| SEC-3 | פריסה ל-Cloud Run עם OIDC של GitHub: אין מפתח שמור ב-GitHub | `.github/workflows/deploy-cloudrun.yml` | ✓ |
| SEC-4 | החלפת מפתח הצפנה בלי לנתק את כולם (המפתח הקודם עדיין פותח) | `api/_lib/crypto.ts`, `docs/compliance/key-management.md` | ✓ |

### הגנה על המידע

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| DATA-1 | HTTPS בלבד, HSTS עם preload | `vercel.json` | ✓ |
| DATA-2 | כל רשומה בשרת חתומה ומוצפנת ב-AES-256-GCM | `api/_lib/crypto.ts` (`seal` / `open`) | ✓ |
| DATA-3 | מסד הנתונים (Upstash / Firestore) לא נגיש מבחוץ, רק דרך השרת | `api/_lib/kv.ts`, `kvFirestore.ts` | ✓ |
| DATA-4 | הנתונים העסקיים של הלקוח נשארים ב-Google Drive שלו, לא אצלנו | `src/lib/google/`, `api/_lib/drive.ts` | ✓ |
| DATA-5 | מזהים רגישים (ת"ז, טלפון) נשמרים כ-hash; כתובת IP מקוצרת ביומן | `docs/compliance/soa.md` 8.11, `api/_lib/audit.ts` | ✓ |

### הגנות דפדפן

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| WEB-1 | כותרות: CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`, Referrer-Policy, COOP, CORP, Permissions-Policy. Cloud Run קורא את אותה רשימה | `vercel.json`, `server/vercelConfig.ts` | ✓ |
| WEB-2 | CSP: `connect-src` סגור לרשימה, `frame-ancestors 'none'`. נשאר `style-src 'unsafe-inline'` (נדרש לכפתור של גוגל) | `vercel.json` | ◐ |
| WEB-3 | CSRF: עוגיות `SameSite` + בדיקת `Origin` מדויקת בכל POST ו-DELETE | `api/_lib/http.ts` `sameOrigin` | ✓ |
| WEB-4 | CORS: אין כותרות CORS בכלל, אתרים אחרים לא יכולים לקרוא תשובות | `api/_lib/http.ts` | ✓ |
| WEB-5 | אין `innerHTML`, `eval` או `dangerouslySetInnerHTML` | כלל ב-`docs/compliance/secure-development.md` | ✓ |
| WEB-6 | כל תשובת API היא `Cache-Control: no-store` | `api/_lib/http.ts` | ✓ |

### קלט, עומס ותקלות

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| IN-1 | כל קלט נקרא עם תקרת גודל לכל נתיב (413 ב-Cloud Run) | `api/_lib/http.ts` `readJson`, `server/index.ts` | ✓ |
| IN-2 | הגבלת קצב לכל נתיב (25 סוגים), כולל שני הנתיבים שנוספו היום | `api/_lib/rate.ts` | ✓ |
| IN-3 | קובץ גיבוי שמעלים נבדק לצורה לפני שחזור; תשובות טפסים מטופלות כלא-אמינות | `src/lib/backup.ts`, `api/_lib/constraintForm.ts` | ✓ |
| IN-4 | מבול מפתחות שגויים ל-`/api/v1` נחסם בלי להירשם (לא דוחק רשומות אמיתיות) | `api/v1.ts`, `api/_lib/v1/` | ✓ |
| IN-5 | `/api/assistant?stt` מחזיר עד 800 תווים מהודעת השגיאה של ספק הדיבור (בלי סודות) | `api/_lib/stt.ts` | ◐ |

### ספקים ועלויות

| בקרה | מה יש | איפה בקוד | מצב |
|---|---|---|---|
| VEN-2 | כל קריאה בתשלום (Claude, קול, תמלול) מותרת רק בשרת האמיתי, לא במחשב הפיתוח | `api/_lib/spendGuard.ts` + `spendGuard.test.ts` | ✓ |
| VEN-3 | תקרת תקציב חודשית; מונה לקול הענן | `api/_lib/budget.ts` | ✓ |
| PRIV-3 | הסכמה של המנהל לפני שמשהו נשלח ל-AI חיצוני; אפשר לבטל | `src/lib/aiConsent.ts` | ✓ |
| PRIV-6 | לקוחות שאינם הבעלים: שום דבר שלהם לא נכנס ליומן Claude | `api/_lib/claudeLog.ts`, CLAUDE.md | ✓ |

---

## חלק 2: כל שאר הבדיקות שרצות

### בדיקות אוטומטיות על כל שינוי

| מה | מתי | איפה |
|---|---|---|
| `npm run verify`: lint, כל בדיקות היחידה, בדיקת טיפוסים, בנייה | כל דחיפה וכל Pull Request | `.github/workflows/verify.yml` |
| `npm audit --omit=dev --audit-level=high`: חבילה עם חולשה חמורה מפילה את הבנייה | כל דחיפה | `.github/workflows/verify.yml` |
| בדיקות דפדפן מלאות (Playwright) על Drive מדומה: כניסה, טפסים, הרשאות, צוותים | כל דחיפה | `e2e/*.e2e.ts`, `npm run e2e` |
| מסד Firestore מול אמולטור של גוגל | כל דחיפה | `kv-firestore` ב-`verify.yml` |
| בדיקת בריאות אחרי פריסה ל-Cloud Run | כל פריסה | `deploy-cloudrun.yml` (`/health`) |
| בדיקות שרת ייעודיות לאבטחה: הפרדת צוותים, ניתוב, ספירת פונקציות, שמירת תקציב, יומן Claude, משוב | כל `verify` | `api/_lib/tenancy.test.ts`, `router.test.ts`, `server.test.ts`, `http.test.ts`, `spendGuard.test.ts` |
| המדריך באפליקציה מכסה כל פיצ'ר | כל `verify` | `src/lib/guide.test.ts` |

### ניטור ויומנים

| מה | איפה | מצב |
|---|---|---|
| Sentry (שרת באירופה): שגיאות מהדפדפן, בלי מידע אישי ובלי החלק שאחרי `?` בכתובת | `src/lib/monitoring.ts`, `monitoring.test.ts` | ✓ |
| יומן אבטחה מוצפן: כניסות, דחיות, קודים שגויים, חסימות, קודי גיבוי, כל שינוי הרשאה. 1000 אחרונים. הבעלים רואה בהגדרות ← אבטחה | `api/_lib/audit.ts`, `src/pages/settings/AuditLog.tsx` | ✓ |
| יומן "מה הלך ל-Claude" | `src/pages/settings/ClaudeLogSection.tsx` | ✓ |
| משימה שפותחת תיקון אוטומטי לשגיאות Sentry כל 4 שעות | `docs/sentry-autofix.md` | ✓ |
| **התראה דחופה לבעלים על פעילות חשודה** | אין. רואים רק כשנכנסים להגדרות | ✗ |
| שמירת היומן 24 חודשים (נדרש בחוק רק מרמה בינונית) | היום: 1000 רשומות אחרונות | ◐ |

### גיבוי והמשכיות

| מה | איפה | מצב |
|---|---|---|
| גיבוי אוטומטי ב-Drive של הבעלים: 14 יומיים, 8 שבועיים | `src/lib/backup.ts` | ✓ |
| עותק אוטומטי לפני כל שחזור (3 אחרונים) | `src/lib/backup.ts` (`beforeRestore`) | ✓ |
| החזרת גרסה בלחיצה (Vercel Instant Rollback), git לכל שינוי | Vercel, GitHub | ✓ |
| עותק שני בתל אביב (Cloud Run + Firestore) | `deploy/cloudrun/`, `server/` | ✓ |
| בדיקת שחזור רבעונית מתועדת | נוהל כתוב ב-`docs/security/restore-runbook.md`; בדיקה אמיתית על Drive חי טרם בוצעה | ✗ |

### שרשרת אספקה

| מה | איפה | מצב |
|---|---|---|
| Dependabot: בקשת עדכון שבועית | `.github/dependabot.yml` | ✓ |
| `package-lock.json` ב-git, `npm ci` ב-CI | שורש הפרויקט | ✓ |
| הרשאות מינימליות ל-GitHub Actions (`contents: read`) | `.github/workflows/*.yml` | ✓ |
| 0 חולשות ב-`npm audit` (תוקן 2026-12-18: שדרוג `@google-cloud/firestore` 7.11.6 ל-9.4.1, שמסיר את `uuid` הפגיע) | `npm audit` | ✓ |

### תהליך פיתוח

| מה | איפה | מצב |
|---|---|---|
| תהליך פיצ'ר: מפרט, ניסוי, תוכנית, בנייה עם סקירה (`change-reviewer`) | `CLAUDE.md` | ✓ |
| סוכן `security-expert` לכל שינוי שחוצה גבול אמון | `.claude/agents/security-expert.md` | ✓ |
| Hook שחוסם פקודות git מסוכנות בתיקייה המשותפת | `.claude/hooks/git-guard.mjs` | ✓ |
| העוזר הקולי בפיתוח עונה ממענה קבוע, לא מוציא כסף | `api/_lib/assistantMock.ts` | ✓ |
| סריקות קוד תקופתיות | `docs/reviews/` | ✓ |
| **הגנת ענף `master`** (שלא יעלה קוד בלי CI ירוק) | לא מופעל | ✗ |
| **בדיקת חדירות חיצונית** | סריקה אוטומטית (OWASP ZAP baseline) בוצעה 18/12/2026: 0 FAIL, 7 WARN בינוניים ומטה, ראו `docs/reviews/2026-12-18-zap-pentest.md`. ביקורת מוסמכת בבני אדם עדיין לא בוצעה | ◐ |

### דפים משפטיים וציבוריים

| מה | איפה | מצב |
|---|---|---|
| מדיניות פרטיות | `public/privacy.html` | ◐ ממתין לעו"ד |
| תנאי שימוש | `public/terms.html` | ◐ ממתין לעו"ד |
| הצהרת נגישות | `public/accessibility.html` | ◐ לא נבדק מול ת"י 5568 |
| דף מחיקת חשבון | `public/delete-account.html` | ✓ |
| דיווח על בעיית אבטחה (RFC 9116) | `public/.well-known/security.txt` | ✓ |

### מסמכי ISO (טיוטות)

`docs/compliance/`: היקף ומדיניות, רשימת סיכונים, רשימת נכסים, ספקים, בקרת גישה, מפתחות, יומנים,
אירועי אבטחה, גיבוי, פיתוח מאובטח, SLA, והצהרת התאמה (SoA). כולם **ממתינים לאישור וחתימה של הבעלים**.

---

## מה עדיין חשוף ב-SmartShift (מסודר לפי חשיבות)

1. אין התראה דחופה על פעילות חשודה (LOG-3).
2. אין הגנת ענף `master` (CHG-4).
3. אין בדיקת שחזור מתועדת (BAK-3).
4. בוצעה סריקה אוטומטית חיצונית (ZAP), לא ביקורת מוסמכת (GOV-5).
5. הסכמי עיבוד מידע (DPA) עם הספקים לא נאספו (VEN-1, תקנה 15).
6. דפי הפרטיות, התנאים והנגישות לא נבדקו על ידי עו"ד ומול ת"י 5568 (PRIV-1, LEG-2).
7. `style-src 'unsafe-inline'` ב-CSP; 800 תווים של שגיאת ספק בתמלול  (קטנים).

# קטע להדבקה ב-CLAUDE.md של כל אפליקציה

הקובץ הזה הוא **לא** התקן עצמו. הוא רק "פתק" קצר שאומר ל-Claude באפליקציה אחרת: "יש תקן, תעבוד לפיו".
התקן המלא נמצא בקובץ אחר (STANDARD.md). לכן באפליקציה חדשה עושים שלושה צעדים:

**צעד 1.** מעתיקים את הטקסט האנגלי שבתוך המסגרת למטה, ומדביקים אותו בסוף הקובץ הזה באפליקציה החדשה:

```
CLAUDE.md
```

**צעד 2.** מעתיקים מ-SmartShift את התקן המלא לאותו מקום באפליקציה החדשה:

```
docs/security/STANDARD.md
```

**צעד 3.** מעתיקים מ-SmartShift גם את תבנית הדוח לאותו מקום:

```
docs/security/REPORT-TEMPLATE.md
```

הטקסט במסגרת כתוב באנגלית בכוונה, כי כך Claude מבין אותו הכי מדויק. הדוחות שהוא יכתוב לך יהיו בעברית.

---

```markdown
## Security standard (mandatory)

This app follows the owner's security standard: `docs/security/STANDARD.md` (controls AUTH, SESS, ACC, SEC,
DATA, WEB, IN, LOG, BAK, SUP, CHG, PRIV, VEN, INC, LEG, GOV, each with a pass/fail test and a mapping to
ISO/IEC 27001:2022 Annex A, ISO/IEC 27017:2026, 27018:2025, 27701:2025, OWASP ASVS 5.0 / Top 10:2025, and the
Israeli Privacy Protection Law (Amendment 13) and Data Security Regulations 2017). Reference implementation:
the SmartShift app (`docs/security/masha7000-controls.md` there).

- App level in the standard: R<1|2|3>. Israeli security level: <individual | basic | medium | high>, because <...>.
  If either is unknown, decide it first (STANDARD.md sections 1 and 2) and ask the owner when it depends on
  what data the app will hold.
- Build to it. Every new feature, route or data field is checked against the controls of this level before it
  is called done. In particular: every server route checks the user and permission on the server (ACC-1); the
  tenant or account always comes from the session, never from the request (ACC-2); secrets only in server env
  vars (SEC-1); every state-changing request checks Origin (WEB-3); no CORS with credentials (WEB-4); every
  public route has a size cap and a rate limit (IN-1, IN-2); sensitive actions write to the security log
  without secrets (LOG-1); a copy is made before any restore, migration or bulk delete (BAK-2); a paid API is
  never called from a dev machine (SEC-5, VEN-2).
- Every security fix comes with an automated test that proves it, and the whole test suite and build run
  again afterwards (CHG-5). Do not weaken an existing control to make something work; ask the owner.
- Audit: when the owner asks for a security check, at the end of every major version, and at least once a
  quarter, go through every control of this app's level, verify each one in the code and on the live site (not
  from memory), fix what can be fixed safely, and write the report with `docs/security/REPORT-TEMPLATE.md` to
  `docs/reviews/<YYYY-MM-DD>-security-audit.md`. Report to the owner in Hebrew, in the same three parts:
  what was checked, what was changed, what is still exposed (most severe first, with who must act), then
  "everything still works" and how he can check it himself.
- Be honest about the source of each requirement: law, ISO (only needed for certification or a customer
  contract), or recommended practice. Never claim the app is "ISO certified" or "compliant"; certification is
  for an organization, by an accredited body. Verify any standard name, edition or clause number against an
  official source before writing it; the standards change (27017:2015 was withdrawn in July 2026).
- Legal items (privacy policy, DPA with each supplier, accessibility statement under IS 5568, DPO, reporting a
  severe incident to the Privacy Protection Authority) are flagged for the owner and a lawyer, not decided by
  Claude.
```

---

## איך משתמשים בזה אחר כך

- בפרויקט חדש: אחרי ההדבקה, לכתוב ל-Claude "תעשה בדיקת אבטחה לפי התקן". הפעם הראשונה תהיה ארוכה יותר,
  כי צריך לקבוע רמה ולבנות את הבסיס.
- בפרויקט קיים: אותו דבר. הדוח הראשון יראה את כל הפערים מול SmartShift.
- כשהתקן מתעדכן (גרסה חדשה של `STANDARD.md` כאן), להעתיק אותו שוב לכל הפרויקטים.

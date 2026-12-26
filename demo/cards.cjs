// Renders the still images the edit needs (background, captions, intro, outro) with a real browser, so Hebrew RTL is correct.
const { chromium } = require('playwright')
const fs = require('fs')
const OUT = __dirname + '/cards'
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT)

const captions = [
  ['בונים צוות', 'עובדים, הסמכות ודירוג כוכבים'],
  ['יומן אישי לכל עובד', 'חודש שלם במבט אחד: עבודה, חופשה, מחלה והשתלמות'],
  ['רכבים וציוד', 'מה צריך בדיקה, ומה יצא משירות'],
  ['אילוצים והצטרפות', 'קישור אחד לעובדים, והתשובות נכנסות ישר ליומן'],
  ['עבודה חדשה', 'תאריך, משמרת, מקום, סוג עבודה וכמה אנשים'],
  ['שיבוץ אוטומטי', 'לפי הסמכות, אילוצים וחלוקה הוגנת, עם תצוגה מקדימה'],
  ['שליחה בוואטסאפ', 'הסידור אצל כל העובדים בלחיצה אחת'],
  ['יומן, דוחות והיסטוריה', 'דוח יומי, ארכיון ודוחות שבועיים וחודשיים'],
  ['הגדרות ויכולות מיוחדות', 'מסכים לפי הצורך, משמרות לפי שעות, 15 שפות'],
  ['שלי, העוזר הקולי', '“תכניס לי עבודה מחר באילת, שני עובדים”<br>“מי פנוי ביום שלישי?”<br>“דני חולה מחר”<br>“מה בדוח היומי?”<br>“כמה ציוד צריך בדיקה?”'],
]
const css = `
 *{box-sizing:border-box;margin:0}
 body{width:1920px;height:1080px;font-family:"Segoe UI","Arial Hebrew",Arial,sans-serif;color:#fff;direction:rtl;overflow:hidden}
 .bg{background:radial-gradient(900px 700px at 25% 50%,#0b3a66 0%,rgba(2,6,23,0) 70%),radial-gradient(800px 600px at 90% 10%,#3b2a0a 0%,rgba(2,6,23,0) 65%),#020617}
 .panel{position:absolute;right:180px;top:0;height:1080px;width:900px;display:flex;flex-direction:column;justify-content:center;gap:28px}
 .bar{width:96px;height:10px;border-radius:5px;background:#fbbf24}
 h1{font-size:92px;font-weight:800;line-height:1.1}
 p{font-size:46px;line-height:1.35;color:#cbd5e1;max-width:860px}
 .brand{position:absolute;left:0;right:0;bottom:48px;text-align:center;font-size:26px;letter-spacing:4px;color:#64748b;direction:ltr}
 .center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px;text-align:center}
 .logo{font-size:190px;font-weight:800;direction:ltr;letter-spacing:2px}
 .logo b{color:#fbbf24}
 .tag{font-size:58px;color:#e2e8f0}
 .sub{font-size:36px;color:#94a3b8}
`
async function shot(browser, name, html, transparent) {
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await p.setContent(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>${css}</style></head>${html}</html>`)
  await p.waitForTimeout(150)
  await p.screenshot({ path: `${OUT}/${name}.png`, omitBackground: transparent })
  await p.close()
}
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  await shot(b, 'bg', '<body class="bg"><div class="brand">SMART SHIFT</div></body>', false)
  for (const [i, [t, s]] of captions.entries())
    await shot(b, `cap${i}`, `<body style="background:transparent"><div class="panel"><div class="bar"></div><h1>${t}</h1><p>${s}</p></div></body>`, true)
  await shot(b, 'intro', '<body class="bg"><div class="center"><div class="logo">Smart <b>Shift</b></div><div class="tag">ניהול משמרות חכם, בלי טעויות</div><div class="sub">מהקמת הצוות ועד השיבוץ, הכול באפליקציה אחת</div></div></body>', false)
  await shot(b, 'outro', '<body class="bg"><div class="center"><div class="logo">Smart <b>Shift</b></div><div class="tag">פחות טלפונים, יותר סדר</div><div class="sub">הסרטון הוקלט על נתוני דוגמה בלבד</div></div></body>', false)
  await b.close()
})()

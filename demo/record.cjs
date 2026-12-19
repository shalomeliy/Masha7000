// Records the Smart Shift walkthrough on the fake Drive (sample data only). Each scene lasts as long as its narration clip (vo/dur.json),
// with the on-screen actions spread across it. Output: $TEMP/masha-demo-raw/*.webm + marks.json (scene start times).
const fs = require('fs')
const path = require('path')
const { launch, seed } = require('./lib.cjs')
const dur = require('./vo/dur.json')
const OUT = path.join(process.env.TEMP || '/tmp', 'masha-demo-raw')
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true })

const CURSOR = () => addEventListener('DOMContentLoaded', () => {
  const dot = document.createElement('div')
  dot.style.cssText = 'position:fixed;z-index:99999;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.28);border:3px solid rgba(255,255,255,.85);pointer-events:none;transition:transform .12s;left:-50px;top:-50px'
  document.documentElement.appendChild(dot)
  addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px' }, true)
  addEventListener('mousedown', () => { dot.style.transform = 'scale(.7)' }, true)
  addEventListener('mouseup', () => { dot.style.transform = 'scale(1)' }, true)
})
const HIDE_DEV = () => {
  for (const el of document.querySelectorAll('p,div,button,span')) {
    const t = el.textContent || ''
    if (el.childElementCount === 0 && (/בדיקה מקומית/.test(t) || /נלמד מ-Claude/.test(t) || /\$\d/.test(t) || /נשאר מהתקציב/.test(t))) el.style.visibility = 'hidden'
  }
}

;(async () => {
  const { browser, ctx } = await launch({ recordVideo: { dir: OUT, size: { width: 540, height: 1080 } } })
  const p = await ctx.newPage()
  const t0 = Date.now()
  const now = () => (Date.now() - t0) / 1000
  const marks = {}
  p.on('pageerror', (e) => console.log('PAGEERR', e.message))
  await p.addInitScript(CURSOR)
  await seed(p)
  const nav = (n) => p.getByRole('navigation').getByRole('button', { name: n, exact: true })
  const vis = (loc) => loc.locator('visible=true').first()
  const T = (t) => vis(p.getByText(t, { exact: true }))
  const B = (name) => vis(p.getByRole('button', { name }))
  const wait = (s) => p.waitForTimeout(s * 1000)
  const tap = async (loc) => {
    await loc.scrollIntoViewIfNeeded()
    const b = await loc.boundingBox()
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 30 }); await wait(0.3)
    await p.mouse.down(); await wait(0.12); await p.mouse.up()
  }
  const scroll = async (dy, secs) => {
    for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, dy / 30); await p.waitForTimeout((secs * 1000) / 30) }
  }
  const hideDev = () => p.evaluate(HIDE_DEV)
  const back = async () => { await tap(vis(p.getByRole('button', { name: 'הגדרות', exact: true }))) }

  // warm-up (trimmed): load next week's jobs into the cache
  let ok = false
  for (let a = 0; a < 5 && !ok; a++) {
    await p.reload(); await p.getByRole('navigation').waitFor(); await wait(1.5)
    await nav('יומן').click(); await wait(1.5)
    await p.getByRole('button', { name: 'השבוע הבא' }).click()
    ok = await p.waitForFunction(() => document.body.innerText.includes('החלפת'), null, { timeout: 8000 }).then(() => true, () => false)
    console.log('warm-up try', a + 1, ok)
  }
  if (!ok) throw new Error('jobs never showed')
  await wait(1)
  await p.getByRole('button', { name: 'השבוע הקודם' }).click(); await wait(0.5)
  marks.begin = now()

  // scenes: [name, [[fraction of the narration, action], ...]]
  const scenes = [
    ['team', [
      [0, () => tap(nav('עובדים'))],
      [0.13, () => tap(B('הוספת עובד'))],
      [0.3, () => tap(B('ביטול'))],
      [0.42, () => tap(T('דני לוי'))],
      [0.6, () => scroll(260, 2.4)],
      [0.9, () => tap(B('ביטול'))],
    ]],
    ['wcal', [
      [0, () => tap(T('דני לוי'))],
      [0.18, () => tap(T('לוח חודשי'))],
      [0.5, () => scroll(300, 2.5)],
      [0.93, async () => { await p.keyboard.press('Escape'); await wait(0.5); await p.keyboard.press('Escape') }],
    ]],
    ['gear', [
      [0, () => tap(nav('ציוד'))],
      [0.08, () => tap(B('הוספת 20 פריטי דוגמה'))],
      [0.17, () => tap(B('כן, להוסיף'))],
      [0.3, () => scroll(650, 3)],
      [0.6, () => tap(nav('הגדרות'))],
      [0.68, () => tap(B(/^רכבים/))],
      [0.77, () => tap(B(/הוספת 14 רכבים/))],
      [0.88, () => scroll(300, 1.6)],
    ]],
    ['constraints', [
      [0, async () => { await back(); await tap(nav('עובדים')) }],
      [0.1, () => tap(T('אילוצים'))],
      [0.5, () => tap(T('הצטרפות'))],
      [0.92, () => tap(T('הצוות'))],
    ]],
    ['job', [
      [0, () => tap(nav('יומן'))],
      [0.1, () => tap(B('עבודה חדשה'))],
      [0.4, () => scroll(330, 2.2)],
      [0.68, () => scroll(330, 2.2)],
      [0.96, () => p.keyboard.press('Escape')],
    ]],
    ['plan', [
      [0, () => tap(B('השבוע הבא'))],
      [0.2, () => tap(B(/שבץ את השבוע/))],
      [0.55, () => scroll(300, 2.2)],
      [0.85, () => tap(B('שמור הכול'))],
    ]],
    ['wa', [
      [0.04, () => tap(B(/שליחת סידור השבוע/))],
      [0.4, () => scroll(380, 3)],
      [0.92, () => tap(B('סגירה'))],
    ]],
    ['report', [
      [0, () => tap(B(/דוח יומי/))],
      [0.3, () => scroll(300, 2)],
      [0.45, () => p.keyboard.press('Escape')],
      [0.52, () => tap(nav('הגדרות'))],
      [0.6, () => tap(B(/^ארכיון/))],
      [0.85, () => tap(T('דוח שבועי'))],
    ]],
    ['settings', [
      [0, async () => { await back() }],
      [0.15, () => tap(B(/^מסכים ותכונות/))],
      [0.5, async () => { await back(); }],
      [0.62, () => tap(B(/^העוזר הקולי/))],
    ]],
    ['voice', [
      [0, async () => { await back(); await tap(nav('Shali')); await wait(0.5); await hideDev() }],
    ]],
  ]
  for (const [name, acts] of scenes) {
    const d = dur[name] + 0.6
    const start = now(); marks[name] = start
    for (const [frac, fn] of acts) {
      const target = start + frac * d - now()
      if (target > 0) await wait(target)
      try { await fn() } catch (e) { console.log('ACT FAIL', name, frac, e.message.split('\n')[0]) }
    }
    const rest = start + d - now()
    if (rest > 0) await wait(rest)
    else console.log('overran', name, (-rest).toFixed(1))
  }
  marks.total = now()
  await ctx.close(); await browser.close()
  fs.writeFileSync(path.join(OUT, 'marks.json'), JSON.stringify(marks, null, 1))
  console.log(marks)
})().catch((e) => { console.error(e); process.exit(1) })

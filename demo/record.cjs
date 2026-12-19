// Records the phone-sized walkthrough on the fake Drive (sample data only). Output: demo/raw/*.webm + marks.json
const fs = require('fs')
const path = require('path')
const { launch, seed } = require('./lib.cjs')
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
  const marks = {}
  const mark = (k) => { marks[k] = (Date.now() - t0) / 1000 }
  p.on('pageerror', (e) => console.log('PAGEERR', e.message))
  await p.addInitScript(CURSOR)
  await seed(p)
  const nav = (n) => p.getByRole('navigation').getByRole('button', { name: n, exact: true })
  const wait = (s) => p.waitForTimeout(s * 1000)
  let mx = 270, my = 540
  const tap = async (loc) => {
    await loc.scrollIntoViewIfNeeded()
    const b = await loc.boundingBox()
    const x = b.x + b.width / 2, y = b.y + b.height / 2
    await p.mouse.move(x, y, { steps: 30 }); await wait(0.35)
    await p.mouse.down(); await wait(0.12); await p.mouse.up(); mx = x; my = y
  }
  const scroll = async (dy, secs) => {
    const steps = 30
    for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, dy / steps); await p.waitForTimeout((secs * 1000) / steps) }
  }
  const hideDev = () => p.evaluate(HIDE_DEV)

  // warm-up (trimmed from the final video): load next week's jobs into the cache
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
  mark('begin')
  // 1. Shali
  await nav('Shali').click(); await wait(0.8); await hideDev()
  mark('shali'); await wait(5)
  // 2. calendar, this week then next week with jobs
  await tap(nav('יומן')); mark('calendar'); await wait(2.5)
  await tap(p.getByRole('button', { name: 'השבוע הבא' })); await p.waitForFunction(() => document.body.innerText.includes('החלפת')); await wait(2)
  await scroll(520, 3.5); await wait(1.5)
  await scroll(-520, 1.2)
  // 3. open a job
  mark('job')
  await tap(p.getByText('החלפת אנטנה').locator('visible=true').first()); await wait(4)
  await p.keyboard.press('Escape'); await wait(0.8)
  // 4. workers
  await tap(nav('עובדים')); mark('workers'); await wait(3)
  await tap(p.getByText('אילוצים', { exact: true }).locator('visible=true').first()); await wait(2.5)
  await tap(p.getByText('הצטרפות', { exact: true }).locator('visible=true').first()); await wait(2.5)
  await tap(p.getByText('הצוות', { exact: true }).locator('visible=true').first()); await wait(1.5)
  // 5. journal
  await tap(nav('יומן אישי')); mark('journal'); await wait(2)
  await tap(p.getByRole('button', { name: 'הוספת רישום' }).last()); await wait(3.5)
  await p.keyboard.press('Escape'); await wait(0.8)
  // 6. settings
  await tap(nav('הגדרות')); mark('settings'); await wait(2.5)
  await scroll(300, 2.5); await wait(1)
  await scroll(-300, 1)
  await tap(p.getByRole('button', { name: /^רכבים/ })); mark('vehicles'); await wait(3.5)
  // 7. back to Shali
  await tap(nav('Shali')); await wait(0.5); await hideDev(); mark('end'); await wait(3.5)
  marks.total = (Date.now() - t0) / 1000
  await ctx.close(); await browser.close()
  fs.writeFileSync(path.join(OUT, 'marks.json'), JSON.stringify(marks, null, 1))
  console.log(marks)
})().catch((e) => { console.error(e); process.exit(1) })

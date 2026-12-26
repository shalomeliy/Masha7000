// Shared helpers for the demo recording: fake Drive (sample data only), phone-sized browser.
const { chromium } = require('playwright')
const BASE = 'http://localhost:5181/'
const iso = (d) => d.toISOString().slice(0, 10)
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d }

async function launch(opts = {}) {
  const browser = await chromium.launch({ channel: 'chrome' })
  const ctx = await browser.newContext({
    viewport: { width: 540, height: 1080 }, deviceScaleFactor: 1, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', hasTouch: true, isMobile: true,
    ...opts,
  })
  return { browser, ctx }
}

const BASE_FILES = {
  'certifications.json': [{ id: 'c1', name: 'אנטנה בגובה 40 מטר' }, { id: 'c2', name: 'טיפוס' }, { id: 'c3', name: 'חשמלאי מוסמך' }],
  'workers.json': [
    { id: 'w1', firstName: 'דני', lastName: 'לוי', mobilePhone: '0501111111', certificationIds: ['c1', 'c2'], certRatings: { c2: 3 }, constraints: [] },
    { id: 'w2', firstName: 'יוסי', lastName: 'כהן', mobilePhone: '0502222222', certificationIds: ['c2'], constraints: [] },
    { id: 'w3', firstName: 'רון', lastName: 'מזרחי', mobilePhone: '0503333333', certificationIds: [], constraints: [] },
    { id: 'w4', firstName: 'אבי', lastName: 'פרץ', mobilePhone: '0504444444', certificationIds: ['c2', 'c3'], constraints: [] },
  ],
  'shift_definitions.json': [
    { id: 's1', name: 'יום', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00' },
    { id: 's2', name: 'לילה', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00', endsNextDay: true },
  ],
  'places.json': [{ id: 'p1', name: 'אילת אתר 123' }],
}

// The fake Drive files are put in sessionStorage BEFORE the app's code runs (init script), so nothing can overwrite them.
async function seed(page) {
  const all = { ...BASE_FILES }
  for (const j of jobsFor()) (all[`shifts-${j.date.slice(0, 7)}.json`] ??= []).push(j)
  const entries = Object.entries(all).map(([name, body]) => [name, { id: `id-${name}`, name, body: JSON.stringify(body), version: 1 }])
  await page.addInitScript((e) => {
    if (!sessionStorage.getItem('dev.mockDrive.files')) sessionStorage.setItem('dev.mockDrive.files', JSON.stringify(e))
    localStorage.setItem('dev.mockDrive', '1')
  }, entries)
  await page.goto(BASE)
  await page.getByRole('navigation').waitFor()
  await page.waitForTimeout(1200)
}

function jobsFor() {
  return [
    { id: 'j1', date: iso(day(1)), shiftDefinitionId: 's1', location: 'אילת אתר 123', jobDescription: 'החלפת אנטנה', crew: [], staffing: [{ certificationIds: ['c1'] }, { certificationIds: ['c2'] }] },
    { id: 'j2', date: iso(day(1)), shiftDefinitionId: 's2', location: 'רמלה', jobDescription: 'בדיקת ציוד', crew: [{ workerId: 'w4' }], staffing: [{ certificationIds: ['c3'] }] },
    { id: 'j3', date: iso(day(2)), shiftDefinitionId: 's1', location: 'באר שבע', jobDescription: 'התקנת מכשור', crew: [], staffing: [{ certificationIds: [] }, { certificationIds: ['c2'] }] },
    { id: 'j4', date: iso(day(3)), shiftDefinitionId: 's1', location: 'אילת אתר 123', jobDescription: 'תחזוקה שוטפת', crew: [], staffing: [{ certificationIds: ['c1'] }] },
    { id: 'j5', date: iso(day(4)), shiftDefinitionId: 's1', location: 'חיפה', jobDescription: 'סקר אתר', crew: [], staffing: [{ certificationIds: [] }] },
    { id: 'j6', date: iso(day(-1)), shiftDefinitionId: 's1', location: 'אילת אתר 123', jobDescription: 'בדיקת אנטנה', crew: [{ workerId: 'w1' }, { workerId: 'w2' }], staffing: [{ certificationIds: ['c1'] }, { certificationIds: ['c2'] }] },
    { id: 'j7', date: iso(day(-3)), shiftDefinitionId: 's1', location: 'רמלה', jobDescription: 'החלפת כבל', crew: [{ workerId: 'w1' }], staffing: [{ certificationIds: [] }] },
    { id: 'j8', date: iso(day(-5)), shiftDefinitionId: 's2', location: 'חיפה', jobDescription: 'כיול מכשור', crew: [{ workerId: 'w1' }, { workerId: 'w4' }], staffing: [{ certificationIds: [] }, { certificationIds: ['c3'] }] },
  ]
}

module.exports = { launch, seed, BASE }

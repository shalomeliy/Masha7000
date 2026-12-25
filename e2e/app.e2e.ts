import { expect, test, type Page } from '@playwright/test'

// The manager's app on the fake Drive: every tab opens, nothing crashes, and opening the app lists
// Drive once instead of searching for every file.

async function openWithFakeDrive(page: Page) {
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.setItem('dev.mockDrive', '1')
  })
  await page.reload()
  await page.getByRole('navigation').waitFor()
}

// On a cold dev server Vite pre-bundles a package the first time a screen needs it, and the old copy
// of that screen then fails to download; the app reloads once (CrashGuard), as it does after a new
// version in production. A navigation that lands on that reload is simply tried again.
async function reopen(page: Page) {
  await page.waitForLoadState('networkidle')
  try {
    await page.goto('/')
  } catch {
    await page.goto('/')
  }
}

const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true })

// "יומן אישי" is a button in the calendar since 2026-12-19 (its bottom tab became "ציוד"); it opens on today's entries.
async function openJournal(page: Page) {
  await tab(page, 'יומן').click()
  await page.getByRole('button', { name: 'יומן אישי', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'יומן אישי' })).toBeVisible()
}

// The vehicles list lives in Settings since 2026-11-20 (its bottom button became "יומן אישי").
async function openVehicles(page: Page) {
  await tab(page, 'הגדרות').click()
  await page.getByRole('button', { name: /^רכבים/ }).click()
  await expect(page.getByRole('heading', { name: 'רכבים' })).toBeVisible()
}

test('every tab opens without the crash message', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openWithFakeDrive(page)

  await tab(page, 'יומן').click()
  await expect(page.getByRole('heading', { name: 'יומן עבודות' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'עבודה חדשה' })).toBeVisible()

  await tab(page, 'עובדים').click()
  await expect(page.getByRole('heading', { name: 'עובדים' })).toBeVisible()
  await expect(page.getByText('דני לוי')).toBeVisible()

  await openJournal(page)

  await tab(page, 'ציוד').click()
  await expect(page.getByRole('heading', { name: 'ציוד' })).toBeVisible()

  await openVehicles(page)

  await tab(page, 'הגדרות').click()
  await expect(page.getByRole('heading', { name: 'הגדרות' })).toBeVisible()

  await expect(page.getByText('משהו השתבש במסך הזה')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('opening the calendar lists Drive once, not one search per file', async ({ page }) => {
  const searches: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.hostname === 'www.googleapis.com' && u.pathname === '/drive/v3/files' && r.method() === 'GET') searches.push(u.searchParams.get('q') ?? '')
  })
  await openWithFakeDrive(page)
  await tab(page, 'יומן').click()
  await expect(page.getByRole('heading', { name: 'יומן עבודות' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'עבודה חדשה' })).toBeVisible()
  // Before: one search per list (about 16) and per month of shifts.
  expect(searches.filter((q) => q.includes("name = '")).length).toBe(0)
  expect(searches.length).toBeLessThanOrEqual(3)
})

test('a saved vehicle is still there after a reload', async ({ page }) => {
  await openWithFakeDrive(page)
  await openVehicles(page)
  await page.getByRole('button', { name: 'הוספת רכב' }).first().click()
  await page.getByLabel('מספר רישוי').fill('12-345-67')
  await page.getByLabel('דגם').fill('E2E טנדר')
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('E2E טנדר')).toBeVisible()

  await reopen(page)
  await openVehicles(page)
  await expect(page.getByText('E2E טנדר')).toBeVisible()
})

test('a personal log entry needs start and end times, and stays after a reload', async ({ page }) => {
  await openWithFakeDrive(page)
  await openJournal(page)
  await page.getByRole('button', { name: 'הוספת רישום' }).first().click()
  await page.getByLabel('מה עשיתי').fill('E2E סיור בערד')
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'צריך למלא שעת התחלה' })).toBeVisible()
  await page.getByLabel('שעת התחלה').fill('08:30')
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'צריך למלא שעת סיום' })).toBeVisible()
  await page.getByLabel('שעת סיום').fill('12:00')
  await page.getByRole('button', { name: 'שמירה' }).click()
  // The saved entry in the list (the closing form may still hold the same words for a moment).
  const saved = page.getByRole('listitem').getByText('E2E סיור בערד')
  await expect(saved).toBeVisible()
  await expect(page.getByRole('listitem').getByText('08:30–12:00')).toBeVisible()

  await reopen(page)
  await openJournal(page)
  await expect(saved).toBeVisible()
})

test('dictating "שעת התחלה ... שעת סיום ... בערב" fills the time fields while still listening', async ({ page }) => {
  // A stand-in for the phone's speech recognition: says one sentence and keeps listening (never ends).
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''
      interimResults = false
      continuous = false
      onresult: ((e: unknown) => void) | null = null
      onerror = null
      onend = null
      start() {
        setTimeout(() => this.onresult?.({ results: [[{ transcript: 'שעת התחלה 8:30 שעת סיום 5:30 בערב התקנו שתי תרנים בערד' }]] }), 50)
      }
      stop() {}
    }
    const w = globalThis as unknown as { SpeechRecognition: unknown; webkitSpeechRecognition: unknown }
    w.SpeechRecognition = FakeRecognition
    w.webkitSpeechRecognition = FakeRecognition
  })
  await openWithFakeDrive(page)
  await openJournal(page)
  await page.getByRole('button', { name: 'הוספת רישום' }).first().click()
  await page.getByRole('button', { name: 'הקראה' }).click()
  await expect(page.getByLabel('שעת התחלה')).toHaveValue('08:30')
  await expect(page.getByLabel('שעת סיום')).toHaveValue('17:30')
  await expect(page.getByLabel('מה עשיתי')).toHaveValue('התקנו שתי תרנים בערד')
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('08:30–17:30')).toBeVisible()
})

test("a job picks its vehicle from the app's own list: make, model, plate, mark on the right", async ({ page }) => {
  await openWithFakeDrive(page)
  await openVehicles(page)
  for (const [plate, model, make] of [['55-555-55', 'Caddy', 'Volkswagen'], ['11-111-11', 'D-Max', 'Isuzu']]) {
    await page.getByRole('button', { name: 'הוספת רכב' }).first().click()
    await page.getByLabel('מספר רישוי').fill(plate)
    await page.getByLabel('דגם').fill(model)
    await page.getByLabel('יצרן').fill(make)
    await page.getByRole('button', { name: 'שמירה' }).click()
    await expect(page.getByText(plate)).toBeVisible()
  }
  await tab(page, 'יומן').click()
  await page.getByRole('button', { name: 'עבודה חדשה' }).first().click()
  await page.getByRole('button', { name: /^רכב /, exact: false }).first().click()
  const items = page.getByRole('option')
  await expect(items).toHaveText(['בלי', 'Isuzu ‏·‏ D-Max ‏·‏ 11-111-11', 'Volkswagen ‏·‏ Caddy ‏·‏ 55-555-55'])
  // The round mark is on the right of the text, as the rest of the Hebrew screen.
  const row = await items.nth(1).boundingBox()
  const mark = await items.nth(1).locator('span').first().boundingBox()
  expect(mark!.x).toBeGreaterThan(row!.x + row!.width / 2)
  await items.nth(2).click()
  await expect(page.getByRole('option')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Volkswagen/ })).toBeVisible()
})

// The user, 2026-11-23: a look at another tab in the middle of a conversation must not lose it.
// A long press (1 second) on the Shali button, on another screen: Shali listens and answers there,
// in a small card, and the screen stays (owner, 2026-11-26). The browser's listening is a stand-in here.
test('a long press on Shali listens and answers without leaving the screen', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''
      interimResults = false
      continuous = false
      onresult: ((e: unknown) => void) | null = null
      onerror: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      start() {
        setTimeout(() => {
          this.onresult?.({ results: [[{ transcript: 'יוסי חולה מחר' }]] })
          this.onend?.()
        }, 200)
      }
      stop() {}
    }
    ;(globalThis as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition
  })
  await openWithFakeDrive(page)
  await tab(page, 'יומן').click()
  const shali = page.getByRole('navigation').getByRole('button').nth(2)
  // A short tap still opens the Shali screen; this one is held.
  await shali.hover()
  await page.mouse.down()
  await page.waitForTimeout(1300)
  await page.mouse.up()
  const card = page.getByRole('dialog', { name: 'Shali' })
  await expect(card.getByRole('status').filter({ hasText: 'לאשר, או לתקן?' })).toBeVisible()
  await expect(tab(page, 'יומן')).toHaveAttribute('aria-current', 'page')
  await card.getByRole('button', { name: 'אשר' }).click()
  await expect(card.getByRole('button', { name: 'אשר' })).toBeHidden()
  await expect(tab(page, 'יומן')).toHaveAttribute('aria-current', 'page')
})

// Since 2026-11-28 (owner): an open conversation follows the manager to other screens in the small card.
test('a conversation with Shali waits while another tab is looked at', async ({ page }) => {
  await openWithFakeDrive(page)
  await page.getByRole('button', { name: 'הקלדה' }).click()
  await page.getByPlaceholder('אפשר גם להקליד').fill('יוסי חולה מחר')
  await page.getByRole('button', { name: 'שלח' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'לאשר, או לתקן?' })).toBeVisible()
  await tab(page, 'יומן').click()
  const card = page.getByRole('dialog', { name: 'Shali' })
  await expect(card.getByRole('button', { name: 'אשר' })).toBeVisible()
  await tab(page, 'עובדים').click()
  await expect(card.getByRole('button', { name: 'אשר' })).toBeVisible()
  // The center button (Shali) has no text name of its own.
  await page.getByRole('navigation').getByRole('button').nth(2).click()
  await expect(card).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'לאשר, או לתקן?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'אשר' })).toBeVisible()
})

// Owner, 2026-11-29: among people the microphone is turned off; Shali is typed to and answers aloud.
// The keyboard opens only when the typing line is tapped; a tap on the big circle turns the microphone back on.
test('with the microphone off, Shali is typed to, and the big circle turns it back on', async ({ page }) => {
  await openWithFakeDrive(page)
  await page.getByRole('button', { name: 'השתקת המיקרופון שלי' }).click()
  const off = page.getByRole('button', { name: 'המיקרופון שלי מושתק' })
  await expect(off).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'הקלדה', exact: true })).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'המיקרופון שלך מושתק' })).toBeVisible()
  const line = page.getByPlaceholder('אפשר גם להקליד')
  await expect(line).not.toBeFocused()
  await line.fill('יוסי חולה מחר')
  await page.getByRole('button', { name: 'שלח' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'לאשר, או לתקן?' })).toBeVisible()
  // "תקן" turns the microphone back on to listen; the keyboard does not jump up.
  await page.getByRole('button', { name: 'תקן' }).click()
  await expect(page.getByRole('button', { name: 'השתקת המיקרופון שלי' })).toHaveAttribute('aria-pressed', 'false')
  await expect(line).not.toBeFocused()
  await page.getByRole('button', { name: 'השתקת המיקרופון שלי' }).click()
  await page.reload()
  await page.getByRole('navigation').waitFor()
  await expect(page.getByRole('button', { name: 'המיקרופון שלי מושתק' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'הדלקת המיקרופון ודיבור עם Shali' }).click()
  await expect(page.getByRole('button', { name: 'השתקת המיקרופון שלי' })).toHaveAttribute('aria-pressed', 'false')
})

// Owner, 2026-11-29: the button is HIS microphone. Muting it right after talking sends what he said.
test('muting my microphone after talking still gets an answer', async ({ page }) => {
  await page.addInitScript(() => {
    // A stand-in for the phone's speech recognition: it hears one sentence and waits.
    class FakeRecognition {
      onresult: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
      start() {
        setTimeout(() => this.onresult?.({ results: [[{ transcript: 'יוסי חולה מחר' }]] }), 100)
      }
      stop() {
        setTimeout(() => this.onend?.(), 50)
      }
      abort() {}
    }
    Object.assign(globalThis, { webkitSpeechRecognition: FakeRecognition, SpeechRecognition: FakeRecognition })
  })
  await openWithFakeDrive(page)
  await page.getByRole('button', { name: 'דבר עם Shali' }).click()
  await expect(page.getByText('יוסי חולה מחר')).toBeVisible()
  await page.getByRole('button', { name: 'השתקת המיקרופון שלי' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'לאשר, או לתקן?' })).toBeVisible()
})

test('the daily report opens from the workers screen and opens a worker from a line', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openWithFakeDrive(page)
  await tab(page, 'עובדים').click()
  const button = page.getByRole('button', { name: /^דוח יומי/ })
  await expect(button).toBeVisible()
  await button.click()
  const sheet = page.getByRole('dialog', { name: 'דוח יומי' })
  await expect(sheet.getByText(/בהגדרות/)).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  const line = sheet.getByRole('list').last().getByRole('button').first()
  if (await line.count()) {
    await line.click()
    await expect(page.getByRole('dialog').filter({ hasText: /עריכת עובד|עריכת עבודה|עבודה/ }).first()).toBeVisible()
  }
  await expect(page.getByText('משהו השתבש במסך הזה')).toHaveCount(0)
  expect(errors).toEqual([])
})

// A manager's own name for the assistant (Settings > העוזר הקולי, owner 2026-11-29): saved, it is the
// yellow button's label; "חזרה ל-Shali" brings the product name back.
test('a nickname for the assistant shows on the yellow button', async ({ page }) => {
  await openWithFakeDrive(page)
  await tab(page, 'הגדרות').click()
  await page.getByRole('button', { name: /^העוזר הקולי/ }).click()
  await page.getByRole('button', { name: /^כינוי אישי לעוזר/ }).click()
  await page.getByLabel('הכינוי').fill('משה')
  await page.getByLabel('איך העוזר אומר אותו').fill('Moshe')
  await page.getByRole('button', { name: 'שמור כינוי' }).click()
  await expect(page.getByText('נשמר.')).toBeVisible()
  await expect(tab(page, 'משה')).toBeVisible()
  // Up to 5 letters: the field takes no more.
  await page.getByLabel('הכינוי').fill('אברהמי')
  await expect(page.getByLabel('הכינוי')).toHaveValue('אברהמ')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/nickname-settings.png' })
  await page.getByRole('button', { name: 'חזרה ל-Shali' }).click()
  await expect(tab(page, 'Shali')).toBeVisible()
})

test('the daily report schedule: off by default, and once on it opens the report by itself', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The earliest report hour is 06:00; before it on the runner's clock "its hour has passed" is false (CI, 2026-12-18).
  const noon = new Date()
  noon.setHours(12, 0, 0, 0)
  await page.clock.setFixedTime(noon)
  await openWithFakeDrive(page)
  await tab(page, 'הגדרות').click()
  await page.getByRole('button', { name: /^עבודות ושיבוץ/ }).click()
  await page.getByRole('button', { name: /^דוח יומי/ }).click()
  const toggle = page.getByRole('switch', { name: 'שליחת הדוח' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.getByRole('button', { name: /שעת השליחה/ }).click()
  await page.getByRole('option', { name: '06:00' }).click()
  await expect(page.getByRole('button', { name: /שעת השליחה/ })).toContainText('06:00')
  await toggle.click()
  // Its hour has passed today: the calendar opens with the report, once. It may open before the switch
  // can be read again (settings are gone by then), so the open report is the proof that it was turned on.
  // (CI, 2026-11-30: checking the switch here failed when the report was quicker.)
  await expect(page.getByRole('dialog', { name: 'דוח יומי' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'עובדים' })).toBeVisible()
  expect(errors).toEqual([])
})

test('equipment: examples are added only after a confirmation, found by search, and removed with one button', async ({ page }) => {
  await openWithFakeDrive(page)
  await tab(page, 'ציוד').click()
  await expect(page.getByText('עוד אין ציוד')).toBeVisible()
  // Nothing is added by itself: a button, then a second yes.
  await page.getByRole('button', { name: /^הוספת \d+ פריטי דוגמה$/ }).click()
  await page.getByRole('button', { name: 'לא', exact: true }).click()
  await expect(page.getByText('עוד אין ציוד')).toBeVisible()
  await page.getByRole('button', { name: /^הוספת \d+ פריטי דוגמה$/ }).click()
  await page.getByRole('button', { name: 'כן, להוסיף' }).click()
  await expect(page.getByText('Petzl Newton')).toBeVisible()
  await page.getByLabel('חיפוש ציוד').fill('Vertex')
  await expect(page.getByText('Petzl Vertex Vent')).toBeVisible()
  await expect(page.getByText('Petzl Newton')).toHaveCount(0)
  await page.getByLabel('חיפוש ציוד').fill('')

  // An item of my own is not touched by "delete the examples".
  await page.getByRole('button', { name: 'הוספת פריט' }).first().click()
  await page.getByLabel('שם הכלי').fill('E2E מסור')
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('E2E מסור')).toBeVisible()
  await page.getByRole('button', { name: 'מחיקת פריטי הדוגמה' }).click()
  await page.getByRole('button', { name: 'כן, למחוק' }).click()
  await expect(page.getByText('Petzl Newton')).toHaveCount(0)
  await expect(page.getByText('E2E מסור')).toBeVisible()

  await reopen(page)
  await tab(page, 'ציוד').click()
  await expect(page.getByText('E2E מסור')).toBeVisible()
})

// Stage 0 of the worker screens (2026-12-25): a "לינה" job has a place to sleep and whether it is confirmed.
// The two fields show only for that job type, and only the type "לינה" is asked for them.
test('a lodging job asks where the crew sleeps and whether it is confirmed; other jobs do not', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openWithFakeDrive(page)
  await tab(page, 'יומן').click()
  await page.getByRole('button', { name: 'עבודה חדשה' }).first().click()
  await expect(page.getByText('מקום הלינה')).toHaveCount(0)
  await page.getByRole('button', { name: /^לינה/ }).first().click()
  await expect(page.getByText('מקום הלינה')).toBeVisible()
  await expect(page.getByRole('button', { name: 'עדיין לא אושרה' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'אושרה', exact: true }).click()
  await expect(page.getByRole('button', { name: 'אושרה', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

// "תשלים חוסרים" (owner, 2026-12-25): free, never Claude. A job with no crew gets one automatic-assignment read-back;
// with everything staffed Shali asks about a missing detail, and the answer is its own read-back.
test('"תשלים חוסרים" assigns the empty jobs, then asks about a missing detail', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.setItem('dev.mockDrive', '1')
  })
  await page.reload()
  await page.getByRole('navigation').waitFor()
  await page.evaluate(() => {
    const files = JSON.parse(sessionStorage.getItem('dev.mockDrive.files') ?? '[]')
    const d = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
    const m = d.slice(0, 7)
    const body = JSON.stringify([{ id: 'a1', date: d, shiftDefinitionId: 's1', location: 'ערד', jobDescription: '', staffing: [{ count: 1, certificationIds: [] }], crew: [] }])
    files.push([`shifts-${m}.json`, { id: 'id-sh', name: `shifts-${m}.json`, version: 1, body }])
    sessionStorage.setItem('dev.mockDrive.files', JSON.stringify(files))
  })
  await page.reload()
  await page.getByRole('navigation').waitFor()
  await page.getByRole('button', { name: 'השתקת המיקרופון שלי' }).click()
  const line = page.getByPlaceholder('אפשר גם להקליד')
  await line.fill('תשלים חוסרים')
  await page.getByRole('button', { name: 'שלח' }).click()
  // Free (the counter), and a read-back waits for the manager's yes.
  await expect(page.getByText('1 פקודות בחינם, 0 דרך Claude')).toBeVisible()
  await expect(page.getByRole('button', { name: 'אשר' })).toBeVisible()
})

// "חוסרים ביומן" (owner, 2026-12-25): a job with no date opens with its date empty and red (not today),
// and a date picked in the list puts it into the calendar at once.
test('a waiting job: the date field opens empty and red, and a quick date schedules it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.setItem('dev.mockDrive', '1')
  })
  await page.reload()
  await page.getByRole('navigation').waitFor()
  await page.evaluate(() => {
    const files = JSON.parse(sessionStorage.getItem('dev.mockDrive.files') ?? '[]')
    const job = (id: string, location: string) => ({ id, location, jobDescription: 'בדיקה', staffing: [{ certificationIds: [] }], reasonIds: [], createdAt: '2026-12-20T00:00:00Z' })
    files.push(['pending_jobs.json', { id: 'id-pending', name: 'pending_jobs.json', version: 1, body: JSON.stringify([job('j1', 'אשקלון'), job('j2', 'חיפה')]) }])
    sessionStorage.setItem('dev.mockDrive.files', JSON.stringify(files))
  })
  await page.reload()
  await tab(page, 'יומן').click()
  await page.getByRole('button', { name: 'חוסרים ביומן' }).click()
  await page.getByRole('button', { name: 'שיבוץ ביומן' }).first().click()
  const date = page.getByRole('textbox', { name: /^תאריך/ })
  await expect(date).toHaveValue('')
  await expect(date).toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Escape')
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  await page.getByLabel('בחירת תאריך מהירה').first().fill(day)
  // One job left waiting; the other is in the calendar now (so it is listed as not yet staffed).
  await expect(page.getByRole('button', { name: 'שיבוץ ביומן' })).toHaveCount(1)
  expect(errors).toEqual([])
})

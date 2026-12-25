import { expect, test, type Page } from '@playwright/test'

// The search field at the top of Settings: typing filters the screens by name and by the words
// inside them, a result opens its screen, clearing the text brings the normal list back.
// The fake Drive has no server, so the security and API screens are not listed here.

async function openSettings(page: Page) {
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.setItem('dev.mockDrive', '1')
  })
  await page.reload()
  await page.getByRole('navigation').waitFor()
  await page.getByRole('navigation').getByRole('button', { name: 'הגדרות', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'הגדרות', exact: true })).toBeVisible()
}

// The title's search button shows the field (as in the workers screen).
async function openSearch(page: Page) {
  await page.getByRole('button', { name: 'חיפוש', exact: true }).click()
  return page.getByRole('searchbox', { name: 'חיפוש בהגדרות' })
}

test('searching Settings finds the daily report, opens it, and clearing restores the list', async ({ page }) => {
  await openSettings(page)
  const field = await openSearch(page)

  await field.fill('דוח')
  const report = page.getByRole('button', { name: /דוח יומי/ })
  await expect(report).toBeVisible()
  await expect(page.getByText('מה שבוחרים כשפותחים עבודה ביומן')).toHaveCount(0) // the topic row itself is gone, only matching screens are listed

  await report.click()
  await expect(page.getByRole('heading', { name: 'דוח יומי' }).first()).toBeVisible()
  await page.getByRole('button', { name: /הגדרות/ }).first().click()
  await expect(field).toHaveValue('דוח')

  await page.getByRole('button', { name: 'ניקוי החיפוש' }).click()
  await expect(field).toHaveValue('')
  await expect(page.getByText('מה שבוחרים כשפותחים עבודה ביומן')).toBeVisible()

  // Closing the search brings the plain list back.
  await field.fill('דוח')
  await page.getByRole('button', { name: 'חיפוש', exact: true }).click()
  await expect(field).toHaveCount(0)
  await expect(page.getByText('מה שבוחרים כשפותחים עבודה ביומן')).toBeVisible()
})

test('words inside a screen find it, and a word nobody has shows a short message', async ({ page }) => {
  await openSettings(page)
  const field = await openSearch(page)

  for (const [typed, title] of [
    ['גיבוי', /גיבוי ושחזור/],
    ['קול', /קול של Shali/],
    ['משמרת', /תבניות עבודה/], // a word that is only in the screen's keywords
  ] as const) {
    await field.fill(typed)
    await expect(page.getByRole('button', { name: title }).first(), typed).toBeVisible()
  }

  await field.fill('קקקקקק')
  await expect(page.getByText('לא נמצא בהגדרות. נסו מילה אחרת.')).toBeVisible()
})

test('the settings request button opens its screen', async ({ page }) => {
  await openSettings(page)
  await page.getByRole('button', { name: 'בקשת הגדרות' }).click()
  await expect(page.getByRole('heading', { name: 'בקשת הגדרות' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'שליחה' })).toBeDisabled() // nothing written yet
})

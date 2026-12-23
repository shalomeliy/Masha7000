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

test('searching Settings finds the daily report, opens it, and clearing restores the list', async ({ page }) => {
  await openSettings(page)
  const field = page.getByRole('searchbox', { name: 'חיפוש בהגדרות' })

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
})

test('words inside a screen find it, and a word nobody has shows a short message', async ({ page }) => {
  await openSettings(page)
  const field = page.getByRole('searchbox', { name: 'חיפוש בהגדרות' })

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

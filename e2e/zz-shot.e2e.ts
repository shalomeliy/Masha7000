import { test } from '@playwright/test'
test('w', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await page.goto('/')
  await page.evaluate(() => { sessionStorage.clear(); localStorage.setItem('dev.mockDrive', '1') })
  await page.reload()
  await page.getByRole('navigation').waitFor()
  await page.getByRole('navigation').getByRole('button', { name: 'עובדים', exact: true }).click()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: '/tmp/wk.png' })
})

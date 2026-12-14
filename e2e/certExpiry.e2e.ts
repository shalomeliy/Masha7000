import { expect, test } from '@playwright/test'

// A worker with an expired certification: the editor and a drag to another day warn, and both can
// still go on. The job is in next week, so there is always a later day to drag it to.

const iso = (d: Date) => d.toLocaleDateString('sv-SE')

test('an expired certification warns in the editor and on a drag, and can still be approved', async ({ page }) => {
  const now = new Date()
  const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7 - now.getDay())
  const monday = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + 1)
  const seed = {
    'certifications.json': [{ id: 'c2', name: 'טיפוס' }],
    'workers.json': [{ id: 'w1', firstName: 'דני', lastName: 'לוי', certificationIds: ['c2'], certExpiry: { c2: '2020-12-01' }, constraints: [] }],
    'shift_definitions.json': [{ id: 's1', name: 'יום', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00' }],
    [`shifts-${iso(sunday).slice(0, 7)}.json`]: [{ id: 'j1', date: iso(sunday), shiftDefinitionId: 's1', location: 'רמלה', jobDescription: 'אנטנה', crew: [{ workerId: 'w1' }], staffing: [{ certificationIds: ['c2'] }] }],
  }
  await page.addInitScript(
    (files) => {
      localStorage.setItem('dev.mockDrive', '1')
      if (!sessionStorage.getItem('dev.mockDrive.files')) sessionStorage.setItem('dev.mockDrive.files', files)
    },
    JSON.stringify(Object.entries(seed).map(([name, body]) => [name, { id: `id-${name}`, name, body: JSON.stringify(body), version: 1 }])),
  )
  await page.goto('/')
  await page.getByRole('navigation').getByRole('button', { name: 'יומן', exact: true }).click()
  await page.getByRole('button', { name: 'השבוע הבא' }).click()
  const card = page.locator(`#day-${iso(sunday)}`)

  await card.getByRole('button', { name: /אנטנה/ }).click()
  const sheet = page.locator('dialog[open]')
  await expect(sheet.locator('p[data-expired]')).toHaveText('הסמכת טיפוס פגה ב-1.12')
  const save = sheet.getByRole('button', { name: 'שמירה', exact: true })
  await save.click()
  await expect(sheet.getByRole('alert')).toContainText('לחץ שוב על "שמירה"')
  await save.click()
  await expect(sheet).toHaveCount(0)

  // The browser's drag events, sent one by one so the app sees each (a mouse drag does not start them headless).
  const drag = async () => {
    const dataTransfer = await page.evaluateHandle('new DataTransfer()')
    const from = card.locator('[draggable="true"]')
    const to = page.locator(`#day-${iso(monday)}`)
    await from.dispatchEvent('dragstart', { dataTransfer })
    await to.dispatchEvent('dragover', { dataTransfer })
    await to.dispatchEvent('drop', { dataTransfer })
  }
  const ask = page.getByRole('alertdialog', { name: 'הסמכה שפגה' })
  await drag()
  await expect(ask).toContainText('דני לוי: הסמכת טיפוס פגה ב-1.12')
  await ask.getByRole('button', { name: 'ביטול' }).click()
  await expect(card.getByText('רמלה')).toBeVisible()
  await drag()
  await ask.getByRole('button', { name: 'להעביר בכל זאת' }).click()
  await expect(page.locator(`#day-${iso(monday)}`).getByText('רמלה')).toBeVisible()
  await expect(card.getByText('רמלה')).toHaveCount(0)

  // Asked, and then the job's editor is opened: the question goes away.
  const back = page.locator(`#day-${iso(monday)}`)
  await back.locator('[draggable="true"]').dispatchEvent('dragstart', { dataTransfer: await page.evaluateHandle('new DataTransfer()') })
  await card.dispatchEvent('drop', { dataTransfer: await page.evaluateHandle('new DataTransfer()') })
  await expect(ask).toBeInViewport()
  await back.getByRole('button', { name: /אנטנה/ }).click()
  await expect(ask).toHaveCount(0)
})

import { expect, test, type Browser } from '@playwright/test'

// 50 popular phones held upright (20 iPhones, 30 Android): the app opens, nothing scrolls sideways, the bottom
// navigation fits the screen, and the same phone turned sideways gets the "turn upright" cover (portrait only,
// owner's decision 2026-12-25). Sizes are CSS pixels. Runs in Chromium for all of them, so iPhones are tested by
// screen size and pixel ratio, not by Safari's engine.

type Phone = { name: string; w: number; h: number; dpr: number; os: 'ios' | 'android' }

const IPHONES: Phone[] = [
  ['iPhone SE (2020/2022)', 375, 667, 2], ['iPhone 8', 375, 667, 2], ['iPhone 8 Plus', 414, 736, 3],
  ['iPhone X', 375, 812, 3], ['iPhone XR', 414, 896, 2], ['iPhone XS Max', 414, 896, 3],
  ['iPhone 11', 414, 896, 2], ['iPhone 11 Pro', 375, 812, 3], ['iPhone 11 Pro Max', 414, 896, 3],
  ['iPhone 12 mini', 360, 780, 3], ['iPhone 12/13', 390, 844, 3], ['iPhone 12/13 Pro Max', 428, 926, 3],
  ['iPhone 13 mini', 375, 812, 3], ['iPhone 14', 390, 844, 3], ['iPhone 14 Plus', 428, 926, 3],
  ['iPhone 14 Pro', 393, 852, 3], ['iPhone 14 Pro Max', 430, 932, 3], ['iPhone 15 Pro', 393, 852, 3],
  ['iPhone 16', 393, 852, 3], ['iPhone 16 Pro Max', 440, 956, 3],
].map(([name, w, h, dpr]) => ({ name: name as string, w: w as number, h: h as number, dpr: dpr as number, os: 'ios' as const }))

const ANDROIDS: Phone[] = [
  ['Galaxy S8', 360, 740, 4], ['Galaxy S9', 360, 740, 4], ['Galaxy S10', 360, 760, 4],
  ['Galaxy S20', 360, 800, 3], ['Galaxy S21', 360, 800, 3], ['Galaxy S22', 360, 780, 3],
  ['Galaxy S23', 360, 780, 3], ['Galaxy S24', 384, 832, 3], ['Galaxy S24 Ultra', 412, 915, 3.5],
  ['Galaxy A12', 360, 800, 2], ['Galaxy A32', 412, 915, 2.6], ['Galaxy A52', 412, 915, 2.6],
  ['Galaxy A54', 412, 915, 2.6], ['Galaxy Z Flip (outer open)', 412, 914, 2.6], ['Galaxy Note 20 Ultra', 412, 915, 3.5],
  ['Pixel 4a', 393, 851, 2.75], ['Pixel 5', 393, 851, 2.75], ['Pixel 6', 412, 915, 2.6],
  ['Pixel 7', 412, 915, 2.6], ['Pixel 8', 412, 915, 2.6], ['Pixel 8 Pro', 448, 998, 3],
  ['Xiaomi Redmi Note 11', 393, 873, 2.75], ['Xiaomi Redmi Note 12', 393, 851, 2.75], ['Xiaomi 13', 393, 873, 3],
  ['OnePlus 9', 412, 919, 2.6], ['OnePlus Nord', 412, 915, 2.6], ['Motorola Moto G Power', 412, 915, 2],
  ['Huawei P30', 360, 780, 3], ['Oppo Reno 8', 393, 873, 2.75], ['Nokia G21', 360, 800, 2],
].map(([name, w, h, dpr]) => ({ name: name as string, w: w as number, h: h as number, dpr: dpr as number, os: 'android' as const }))

const UA = {
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Phone) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
}

async function open(browser: Browser, p: Phone, landscape: boolean) {
  const context = await browser.newContext({
    viewport: landscape ? { width: p.h, height: p.w } : { width: p.w, height: p.h },
    deviceScaleFactor: p.dpr,
    isMobile: true,
    hasTouch: true,
    userAgent: UA[p.os],
  })
  const page = await context.newPage()
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.setItem('dev.mockDrive', '1')
  })
  await page.reload()
  return { context, page }
}

test.describe.configure({ mode: 'parallel' })

for (const p of [...IPHONES, ...ANDROIDS]) {
  test(`${p.os} ${p.name} ${p.w}x${p.h}: upright fits, sideways is covered`, async ({ browser }) => {
    const up = await open(browser, p, false)
    try {
      const nav = up.page.getByRole('navigation')
      await nav.waitFor()
      await expect(up.page.getByTestId('rotate-notice')).toBeHidden()
      // A string, because the e2e files are type-checked without the DOM library.
      const m = (await up.page.evaluate(`({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        navRight: document.querySelector('nav').getBoundingClientRect().right,
        navLeft: document.querySelector('nav').getBoundingClientRect().left,
      })`)) as { scrollW: number; innerW: number; navRight: number; navLeft: number }
      expect(m.scrollW, 'page scrolls sideways').toBeLessThanOrEqual(m.innerW)
      expect(m.navLeft).toBeGreaterThanOrEqual(0)
      expect(m.navRight).toBeLessThanOrEqual(m.innerW + 0.5)
    } finally {
      await up.context.close()
    }
    const side = await open(browser, p, true)
    try {
      await expect(side.page.getByTestId('rotate-notice')).toBeVisible()
    } finally {
      await side.context.close()
    }
  })
}

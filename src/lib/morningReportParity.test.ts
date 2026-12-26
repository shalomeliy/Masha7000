import { describe, expect, it } from 'vitest'
import { expiryState, reportDay, scheduleOf } from '../../api/_lib/morningReport'
import { expiryState as appExpiryState } from './certExpiry'
import { REPORT_FREQUENCIES, reportDay as appReportDay, scheduleOf as appScheduleOf } from './dailyReport'

// The morning mail (api/_lib/morningReport.ts) keeps small copies of the app's rules, because api/ cannot import src/.
// This runs both on the same input, so the copies cannot drift (same idea as apiNormalize.test.ts).

const TODAY = '2026-12-22'

describe('copies of the app rules do not drift', () => {
  it('the schedule and the report days read like src/lib/dailyReport.ts', () => {
    const saved: Parameters<typeof appScheduleOf>[0][] = [undefined, {}, { dailyReport: { on: true } }, ...REPORT_FREQUENCIES.flatMap((frequency) => [0, 3, 6, 9, -1].map((weekday) => ({ dailyReport: { on: true, frequency, weekday } }))), { dailyReport: { on: 'yes', frequency: 'x' } as never }]
    for (const s of saved) {
      const mine = scheduleOf(s)
      const app = appScheduleOf(s)
      expect([mine.on, mine.frequency, mine.weekday]).toEqual([app.on, app.frequency, app.weekday])
      for (let i = 0; i < 7; i++) {
        const day = new Date(2026, 11, 13 + i, 12)
        expect(reportDay(mine, day.getDay())).toBe(appReportDay(app, day))
      }
    }
  })

  it('certification expiry reads like src/lib/certExpiry.ts', () => {
    for (const until of [undefined, '2026-12-21', '2026-12-22', '2027-01-21', '2027-01-22'])
      expect(expiryState(until, TODAY)).toBe(appExpiryState({ certExpiry: until ? { c: until } : undefined }, 'c', TODAY))
  })
})


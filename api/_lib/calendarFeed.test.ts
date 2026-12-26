import { describe, expect, it } from 'vitest'
import { buildIcs, eventOf, israelToUtc, makeFeedToken, readFeedToken } from './calendarFeed.js'
import type { StoredShift } from './v1/normalize.js'

const shift = (o: Partial<StoredShift>): StoredShift => ({ id: 's1', date: '2026-12-24', location: 'נתב"ג', jobDescription: 'בדיקת מערכת', crew: [], staffing: [], ...o })
const KEY = Buffer.alloc(32, 3).toString('base64')

describe('israelToUtc', () => {
  it('uses +2 in winter and +3 in summer', () => {
    expect(israelToUtc('2026-12-24', '07:00')).toBe('20261224T050000Z')
    expect(israelToUtc('2026-07-01', '07:00')).toBe('20260701T040000Z')
  })
  it('crosses midnight correctly', () => {
    expect(israelToUtc('2026-12-24', '01:30')).toBe('20261223T233000Z')
  })
})

describe('eventOf', () => {
  const kinds = [
    { id: 'day', startTime: '07:00', endTime: '16:00' },
    { id: 'night', startTime: '07:00', endTime: '16:00', endsNextDay: true },
  ]
  it('a day job runs from the type start to its end', () => {
    expect(eventOf(shift({ shiftDefinitionId: 'day' }), kinds)).toMatchObject({ allDay: false, start: '20261224T050000Z', end: '20261224T140000Z', summary: 'משמרת: נתב"ג', uid: 's1@smartshift' })
  })
  it('a night job ends 16:00 the next day', () => {
    expect(eventOf(shift({ shiftDefinitionId: 'night' }), kinds)).toMatchObject({ start: '20261224T050000Z', end: '20261225T140000Z' })
  })
  it('the manager start time wins over the type start', () => {
    expect(eventOf(shift({ shiftDefinitionId: 'day', startTime: '09:30' }), kinds)).toMatchObject({ start: '20261224T073000Z' })
  })
  it('an urgent job uses its own hours, end next day 16:00 by default', () => {
    expect(eventOf(shift({ urgent: true, startTime: '10:00' }), kinds)).toMatchObject({ start: '20261224T080000Z', end: '20261225T140000Z' })
  })
  it('a lodging job adds the sleeping place and its state to the description, other jobs do not', () => {
    const k = [{ id: 'plus', startTime: '07:00', endTime: '16:00', endsNextDay: true, thenJob: true }, ...kinds]
    expect(eventOf(shift({ shiftDefinitionId: 'plus', lodging: { place: 'מלון דן', approved: true } }), k)?.description).toBe('בדיקת מערכת\nלינה: מלון דן, אושרה')
    expect(eventOf(shift({ shiftDefinitionId: 'plus' }), k)?.description).toBe('בדיקת מערכת\nלינה: עדיין לא אושרה')
    expect(eventOf(shift({ shiftDefinitionId: 'night', lodging: { place: 'x', approved: true } }), k)?.description).toBe('בדיקת מערכת')
  })
  it('a job with no hours is an all-day event', () => {
    expect(eventOf(shift({}), kinds)).toMatchObject({ allDay: true, start: '20261224', end: '20261225' })
  })
})

describe('buildIcs', () => {
  it('is CRLF text, escapes, folds long lines without cutting a Hebrew letter', () => {
    const e = eventOf(shift({ jobDescription: 'א'.repeat(120) + ', שורה\nשנייה; סוף' }), [])!
    const text = buildIcs('SmartShift', [e], new Date('2026-12-23T10:00:00Z'))
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true)
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
    const unfolded = text.replace(/\r\n /g, '')
    expect(unfolded).toContain('\\, שורה\\nשנייה\\; סוף')
    expect(unfolded).toContain('DTSTART;VALUE=DATE:20261224')
    expect(unfolded).not.toContain('\ufffd')
  })
  it('an empty calendar is still a valid calendar', () => {
    expect(buildIcs('SmartShift', [], new Date())).toContain('BEGIN:VCALENDAR')
  })
})

describe('feed token', () => {
  it('round-trips and refuses a changed team, worker, epoch or signature', () => {
    const t = makeFeedToken(KEY, 'tm_abc12345678', 'w.1', 'ep1')
    expect(readFeedToken(KEY, t)).toEqual({ teamId: 'tm_abc12345678', workerId: 'w.1', epoch: 'ep1' })
    const [team, w, ep, sig] = t.split('.')
    expect(readFeedToken(KEY, [ 'root', w, ep, sig ].join('.'))).toBeNull()
    expect(readFeedToken(KEY, [team, w, 'ep2', sig].join('.'))).toBeNull()
    expect(readFeedToken(KEY, `${team}.${w}.${ep}.x${sig.slice(1)}`)).toBeNull()
    expect(readFeedToken(Buffer.alloc(32, 4).toString('base64'), t)).toBeNull()
    expect(readFeedToken(KEY, 'a.b')).toBeNull()
    expect(readFeedToken(KEY, 5)).toBeNull()
  })
})

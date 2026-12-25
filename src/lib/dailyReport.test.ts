import { describe, expect, it } from 'vitest'
import { dailyReport, reportDue, reportSpeech, scheduleOf, sendDue } from './dailyReport'
import type { GapContext } from './gaps'
import type { ShiftDefinition, ShiftRecord, Worker } from '../types/models'

const day: ShiftDefinition = { id: 'day', name: 'יום', startTime: '07:00', endTime: '16:00', requiredCertificationIds: [] }
const certifications = [{ id: 'climber', name: 'טפסן' }, { id: 'first-aid', name: 'עזרה ראשונה', noExpiry: true as const }]
const today = '2026-11-28' // Saturday; tomorrow is Sunday 29.11

const worker = (id: string, over: Partial<Worker> = {}): Worker => ({
  id,
  firstName: id,
  lastName: 'כהן',
  mobilePhone: '0501234567',
  emergencyPhone1: '0507654321',
  certificationIds: [],
  constraints: [],
  ...over,
})
const shift = (id: string, date: string, over: Partial<ShiftRecord> = {}): ShiftRecord => ({
  id,
  date,
  shiftDefinitionId: 'day',
  location: 'ערד',
  jobDescription: 'התקנה',
  crew: [],
  staffing: [{}],
  ...over,
})
const ctx = (workers: Worker[], records: ShiftRecord[]): GapContext => ({ workers, records, defs: [day], certifications })
const texts = (c: GapContext) => dailyReport(c, today).map((i) => `${i.group}|${i.text}`)

describe('dailyReport: lodging jobs', () => {
  const plus: ShiftDefinition = { id: 'plus', name: 'לינה', startTime: '07:00', endTime: '16:00', endsNextDay: true, thenJob: true, requiredCertificationIds: [] }
  const c = (records: ShiftRecord[]): GapContext => ({ workers: [worker('a'), worker('b'), worker('c')], records, defs: [day, plus], certifications })
  const crewed = (id: string) => ({ crew: [{ workerId: id }] })

  it('warns about a lodging job in the next two days with no place or not confirmed', () => {
    const a = shift('a', '2026-11-29', { shiftDefinitionId: 'plus', ...crewed('a') })
    const b = shift('b', '2026-11-30', { shiftDefinitionId: 'plus', location: 'חיפה', lodging: { place: 'מלון דן', approved: false }, ...crewed('b') })
    const ok = shift('c', '2026-11-30', { shiftDefinitionId: 'plus', location: 'עכו', lodging: { place: 'מלון דן', approved: true }, ...crewed('c') })
    expect(texts(c([a, b, ok]))).toEqual(['urgent|מחר בערד: אין מקום לינה, הלינה עוד לא אושרה', 'urgent|שני 30.11 בחיפה: הלינה עוד לא אושרה'])
  })

  it('does not warn about a plain job, a lodging job later than the day after tomorrow, or an urgent job', () => {
    const plain = shift('p', '2026-11-29', { ...crewed('a') })
    const later = shift('l', '2026-12-05', { shiftDefinitionId: 'plus', ...crewed('b') })
    expect(texts(c([plain, later]))).toEqual([])
  })
})

describe('dailyReport: the next two days', () => {
  it('is empty when everything is in order', () => {
    const s = shift('s', '2026-11-29', { crew: [{ workerId: 'a' }] })
    expect(dailyReport(ctx([worker('a')], [s]), today)).toEqual([])
  })

  it('empty places are not in the report (the calendar button lists and assigns them)', () => {
    const a = shift('a', '2026-11-29', { staffing: [{}, {}] })
    const b = shift('b', '2026-11-30', { location: 'חיפה', staffing: [{}, {}], crew: [{ workerId: 'x' }] })
    expect(texts(ctx([worker('x')], [a, b]))).toEqual([])
  })

  it('a worker who reported sick is named in tomorrow\'s job', () => {
    const s = shift('s', '2026-11-29', { crew: [{ workerId: 'a' }] })
    const sick = worker('a', { status: 'sick', sickUntil: '2026-11-30' })
    expect(texts(ctx([sick], [s]))).toEqual(['urgent|מחר בערד: a כהן במחלה עד 30.11'])
  })

  it('a worker booked in two jobs at once, and a cert that expires before the job', () => {
    const climb = { certificationIds: ['climber'] }
    const w = worker('a', { certificationIds: ['climber'], certRatings: { climber: 4 }, certExpiry: { climber: '2026-11-29' } })
    const one = shift('one', '2026-11-30', { staffing: [climb], crew: [{ workerId: 'a' }] })
    const two = shift('two', '2026-11-30', { location: 'אילת', staffing: [climb], crew: [{ workerId: 'a' }] })
    const lines = texts(ctx([w], [one, two]))
    expect(lines[0]).toContain('a כהן משובץ גם בעבודה אחרת באותו זמן')
    expect(lines[0]).toContain('ההסמכה טפסן של a כהן לא בתוקף ביום העבודה')
  })

  it('skips closed jobs, past jobs and jobs three days away', () => {
    const recs = [shift('c', '2026-11-29', { closure: { outcome: 'done' } as ShiftRecord['closure'] }), shift('p', '2026-11-27'), shift('far', '2026-12-01')]
    expect(dailyReport(ctx([], recs), today).filter((i) => i.group === 'urgent')).toEqual([])
  })
})

describe('dailyReport: missing data', () => {
  it('a worker with no mobile or emergency phone, a cert without stars or expiry', () => {
    const w = worker('a', { mobilePhone: '', emergencyPhone1: undefined, certificationIds: ['climber', 'first-aid'], certRatings: { climber: 0, 'first-aid': 0 } })
    expect(texts(ctx([w], []))).toEqual([
      'data|a כהן: אין טלפון נייד, אין טלפון חירום, אין כוכבים בהסמכה טפסן, אין תאריך תוקף להסמכה טפסן, אין כוכבים בהסמכה עזרה ראשונה',
    ])
  })

  it('leaves out inactive workers', () => {
    expect(dailyReport(ctx([worker('a', { status: 'inactive', mobilePhone: '' })], []), today)).toEqual([])
  })

  it('a future job without a place or a description', () => {
    const s = shift('s', '2026-12-10', { location: '', jobDescription: ' ', crew: [{ workerId: 'a' }] })
    expect(texts(ctx([worker('a')], [s]))).toEqual(['data|עבודה חמישי 10.12: אין מיקום, אין תיאור עבודה'])
  })

  it('opens the job or the worker from each line', () => {
    const sick = worker('a', { mobilePhone: '', status: 'sick', sickUntil: '2026-11-30' })
    const items = dailyReport(ctx([sick], [shift('s', '2026-11-29', { crew: [{ workerId: 'a' }] })]), today)
    expect(items.map((i) => i.shiftId ?? i.workerId)).toEqual(['s', 'a'])
  })
})

describe('reportDue and reportSpeech', () => {
  it('is due from the chosen hour', () => {
    expect(reportDue(new Date(2026, 10, 28, 17, 59))).toBe(false)
    expect(reportDue(new Date(2026, 10, 28, 18, 0))).toBe(true)
    expect(reportDue(new Date(2026, 10, 28, 20, 0), '21:00')).toBe(false)
  })

  it('says the urgent lines and only counts the missing data', () => {
    const sick = worker('a', { mobilePhone: '', status: 'sick', sickUntil: '2026-11-30' })
    const items = dailyReport(ctx([sick], [shift('s', '2026-11-29', { crew: [{ workerId: 'a' }] })]), today)
    expect(reportSpeech(items)).toBe('בעיה אחת בעבודות הקרובות. מחר בערד: a כהן במחלה עד 30.11. ועוד פריט אחד של פרטים חסרים, במסך הדוח היומי.')
    expect(reportSpeech([])).toContain('נקי')
  })
})

describe('the report schedule', () => {
  it('is off by default, at 18:00, every day', () => {
    expect(scheduleOf(undefined)).toEqual({ on: false, time: '18:00', frequency: 'daily', weekday: 0 })
    expect(scheduleOf({ dailyReportHour: '20:00' }).time).toBe('20:00')
  })

  it('is due only when on, on a report day, from its hour', () => {
    const at = (iso: string) => new Date(iso) // local time
    const s = { on: true, time: '18:00', frequency: 'workdays' as const, weekday: 0 }
    expect(sendDue({ ...s, on: false }, at('2026-11-30T19:00'))).toBe(false)
    expect(sendDue(s, at('2026-11-30T17:59'))).toBe(false) // Monday
    expect(sendDue(s, at('2026-11-30T18:00'))).toBe(true)
    expect(sendDue(s, at('2026-12-04T19:00'))).toBe(false) // Friday
    expect(sendDue({ ...s, frequency: 'weekly', weekday: 5 }, at('2026-12-04T19:00'))).toBe(true)
    expect(sendDue({ ...s, frequency: 'daily' }, at('2026-12-05T19:00'))).toBe(true)
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { LIMITS } from './rate.js'
import { buildReport, cronAuthorized, israelToday, morningMail, runMorningReport, type Io, type TeamData } from './morningReport.js'
import { reportError } from './serverErrors.js'
import type { StoredShift, StoredWorker } from './v1/normalize.js'

const TODAY = '2026-12-22' // a Tuesday
const worker = (id: string, first: string, certExpiry: Record<string, string>, status = 'active'): StoredWorker =>
  ({ id, firstName: first, lastName: 'כהן', certificationIds: Object.keys(certExpiry), certExpiry, constraints: [], status }) as StoredWorker
const shift = (id: string, date: string, crew: number, places: number, extra: Partial<StoredShift> = {}): StoredShift =>
  ({ id, date, location: 'ערד', jobDescription: '', crew: Array.from({ length: crew }, (_, i) => ({ workerId: `w${i}` })), staffing: Array.from({ length: places }, () => ({})), ...extra }) as StoredShift

const data = (over: Partial<TeamData> = {}): TeamData => ({
  settings: { dailyReport: { on: true } },
  workers: [worker('a', 'דני', { climb: '2026-12-01' }), worker('b', 'רינה', { climb: '2027-01-10' }), worker('c', 'יוסי', { climb: '2026-12-01' }, 'inactive'), worker('d', 'נועה', { climb: '2026-11-01', life: '2026-12-01' })],
  certifications: [{ id: 'climb', name: 'טיפוס' }, { id: 'life', name: 'חיים', noExpiry: true }],
  shifts: [shift('s1', '2026-12-23', 1, 3, { startTime: '07:00' }), shift('s2', '2026-12-23', 0, 1, { location: 'עכו' }), shift('s3', '2026-12-24', 2, 2), shift('s4', '2026-12-23', 0, 2, { closure: { outcome: 'done', reasonIds: [], closedAt: '' } as StoredShift['closure'] })],
  certExpiry: true,
  ...over,
})

describe('buildReport', () => {
  it('lists expired and soon certifications, never inactive workers or no-expiry ones, expired first', () => {
    expect(buildReport(data(), TODAY).certs).toEqual(['נועה כהן: טיפוס פג תוקף ב-1.11.2026', 'דני כהן: טיפוס פג תוקף ב-1.12.2026', 'רינה כהן: טיפוס התוקף נגמר ב-10.1.2027'])
  })

  it('names tomorrow and the day after jobs that lack a crew, skipping closed jobs and full ones', () => {
    expect(buildReport(data(), TODAY).gaps).toEqual(['מחר בערד: חסרים 2 עובדים', 'מחר בעכו: אין אף עובד משובץ'])
  })

  it("lists tomorrow's open jobs with their crew", () => {
    expect(buildReport(data(), TODAY).tomorrow).toEqual(['ערד 07:00: 1 מתוך 3 משובצים', 'עכו: 0 מתוך 1 משובצים'])
  })

  it('names a lodging job tomorrow or the day after with no place or not confirmed, like the app report', () => {
    const full = { crew: [{ workerId: 'a' }], staffing: [{}] }
    const shifts = [
      shift('l1', '2026-12-23', 1, 1, { shiftDefinitionId: 'plus', location: 'ערד', ...full }),
      shift('l2', '2026-12-24', 1, 1, { shiftDefinitionId: 'plus', location: 'עכו', lodging: { place: 'מלון דן', approved: false }, ...full }),
      shift('l3', '2026-12-24', 1, 1, { shiftDefinitionId: 'plus', location: 'חיפה', lodging: { place: 'מלון דן', approved: true }, ...full }),
      shift('d1', '2026-12-23', 1, 1, { shiftDefinitionId: 'day', location: 'צפת', ...full }),
    ]
    expect(buildReport(data({ shifts, lodgingKindIds: ['plus'] }), TODAY).gaps).toEqual(['מחר בערד: אין מקום לינה, הלינה עוד לא אושרה', '24.12 בעכו: הלינה עוד לא אושרה'])
    expect(buildReport(data({ shifts }), TODAY).gaps).toEqual([])
  })

  it('leaves expiry out when the team turned it off', () => {
    expect(buildReport(data({ certExpiry: false }), TODAY).certs).toEqual([])
  })

  it('a clean day is empty', () => {
    expect(buildReport(data({ workers: [], shifts: [] }), TODAY)).toEqual({ certs: [], gaps: [], tomorrow: [] })
  })
})

describe('the mail', () => {
  it('is plain text to the owner, counts what to fix, and shows no phone or id', () => {
    const m = morningMail(buildReport(data(), TODAY), 'boss@x.com', 'Shali <a@b.c>', TODAY)
    expect(m.to).toEqual(['boss@x.com'])
    expect(m.subject).toContain('5 דברים לטפל')
    expect(m.text).toContain('עבודות בלי צוות מלא')
    expect(m).not.toHaveProperty('html')
  })

  it('cuts a long list', () => {
    const many = { certs: Array.from({ length: 30 }, (_, i) => `x${i}`), gaps: [], tomorrow: [] }
    expect(morningMail(many, 'a@b.c', 'f', TODAY).text).toContain('ועוד 10')
  })
})

describe('Israel day', () => {
  it('uses Israel time, not UTC: a cron at 22:30 UTC is already tomorrow there', () => {
    expect(israelToday(new Date('2026-12-21T22:30:00Z'))).toBe('2026-12-22')
    expect(israelToday(new Date('2026-12-22T04:00:00Z'))).toBe('2026-12-22')
  })
})

const NOW = new Date('2026-12-22T04:00:00Z')
function fakeIo(teams: Record<string, TeamData | null | Error>, over: Partial<Io> = {}) {
  const sent: { to: string[]; subject: string }[] = []
  const claimed = new Set<string>()
  const fail = vi.fn(async () => {})
  const io: Io = {
    teams: async () => Object.keys(teams).map((id) => ({ id, to: `${id}@x.com` })),
    load: async (t) => {
      const v = teams[t.id]
      if (v instanceof Error) throw v
      return v
    },
    claim: async (k) => (claimed.has(k) ? false : (claimed.add(k), true)),
    release: async (k) => void claimed.delete(k),
    send: async (m) => (sent.push({ to: m.to, subject: m.subject }), true),
    fail,
    ...over,
  }
  return { io, sent, fail, claimed }
}

describe('runMorningReport', () => {
  it('happy path: a team that turned it on gets one mail', async () => {
    const { io, sent } = fakeIo({ root: data() })
    const r = await runMorningReport('from', NOW, io)
    expect(r).toMatchObject({ date: TODAY, teams: 1, sent: 1, failed: 0 })
    expect(sent).toEqual([{ to: ['root@x.com'], subject: expect.stringContaining('דוח בוקר') }])
  })

  it('sends nothing for a team with the switch off (the default) or no Drive', async () => {
    const { io, sent } = fakeIo({ a: data({ settings: null }), b: data({ settings: { dailyReport: { on: false } } }), c: null })
    const r = await runMorningReport('from', NOW, io)
    expect(sent).toEqual([])
    expect(r.skipped).toMatchObject({ off: 2, noDrive: 1 })
  })

  it('respects the days the manager picked', async () => {
    const workdays = { dailyReport: { on: true, frequency: 'workdays' } }
    const { io, sent } = fakeIo({ a: data({ settings: workdays }) })
    expect((await runMorningReport('from', new Date('2026-12-25T04:00:00Z'), io)).skipped.notToday).toBe(1) // Friday
    expect(sent).toEqual([])
    expect((await runMorningReport('from', NOW, io)).sent).toBe(1) // Tuesday
  })

  it('a second cron call the same day sends nothing more', async () => {
    const { io, sent } = fakeIo({ root: data() })
    await runMorningReport('from', NOW, io)
    const again = await runMorningReport('from', NOW, io)
    expect(again.skipped.already).toBe(1)
    expect(sent).toHaveLength(1)
  })

  it('a clean day sends nothing', async () => {
    const { io, sent } = fakeIo({ root: data({ workers: [], shifts: [] }) })
    expect((await runMorningReport('from', NOW, io)).skipped.clean).toBe(1)
    expect(sent).toEqual([])
  })

  // The real failures: the mail service refuses, the Drive breaks, the team list is unreadable.
  it('REAL FAILURE: the mail is refused: counted, reported, and today can be tried again', async () => {
    const { io, fail, claimed } = fakeIo({ root: data() }, { send: async () => false })
    const r = await runMorningReport('from', NOW, io)
    expect(r).toMatchObject({ sent: 0, failed: 1 })
    expect(fail).toHaveBeenCalledWith('send', expect.any(Error))
    expect(claimed.size).toBe(0)
  })

  it('REAL FAILURE: one broken Drive does not stop the other teams', async () => {
    const { io, sent, fail } = fakeIo({ bad: new Error('drive 500'), good: data() })
    const r = await runMorningReport('from', NOW, io)
    expect(r).toMatchObject({ sent: 1, failed: 1 })
    expect(sent).toHaveLength(1)
    expect(fail).toHaveBeenCalledWith('team', expect.any(Error))
  })

  it('REAL FAILURE: an unreadable team list is reported, nothing crashes', async () => {
    const { io, fail } = fakeIo({}, { teams: async () => { throw new Error('store down') } })
    expect(await runMorningReport('from', NOW, io)).toMatchObject({ teams: 0, sent: 0, failed: 1 })
    expect(fail).toHaveBeenCalledWith('teams', expect.any(Error))
  })
})

describe('the cron call', () => {
  const call = (auth?: string) => new Request('https://x/api/morning-report', { headers: auth ? { authorization: auth } : {} })
  it('only the right secret passes; no secret set refuses everyone', async () => {
    expect(await cronAuthorized(call('Bearer s3cret'), 's3cret')).toBe(true)
    expect(await cronAuthorized(call('Bearer other'), 's3cret')).toBe(false)
    expect(await cronAuthorized(call(), 's3cret')).toBe(false)
    expect(await cronAuthorized(call('Bearer '), '')).toBe(false)
  })

  it('wrong secrets are rate limited', () => {
    expect(LIMITS.cronBad.max).toBeLessThanOrEqual(10)
  })

  const vercel = JSON.parse(readFileSync(join(__dirname, '..', '..', 'vercel.json'), 'utf8')) as { crons: { path: string; schedule: string }[]; rewrites: { source: string }[] }
  it('vercel.json runs it once a day at a fixed hour (Hobby plan: daily at most, 2 crons at most)', () => {
    const cron = vercel.crons.find((c) => c.path === '/api/morning-report')!
    expect(cron).toBeDefined()
    expect(cron.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/)
    expect(vercel.crons.length).toBeLessThanOrEqual(2)
    expect(vercel.rewrites.some((r) => r.source === cron.path)).toBe(true)
  })
})

describe('error report to Sentry', () => {
  it('posts an envelope with only the stage and the error class, never a message', async () => {
    process.env.SENTRY_DSN = 'https://abc@o1.ingest.de.sentry.io/42'
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    const err = Object.assign(new Error('secret@person.com refused'), { name: 'DriveFailed' })
    expect(await reportError('team', err, fetcher as unknown as typeof fetch)).toBe(true)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/')
    expect(init.body).toContain('DriveFailed')
    expect(init.body).not.toContain('secret@person.com')
    delete process.env.SENTRY_DSN
  })

  it('never throws: no DSN or a dead network just returns false', async () => {
    delete process.env.SENTRY_DSN
    delete process.env.VITE_SENTRY_DSN
    expect(await reportError('x', new Error('e'))).toBe(false)
    process.env.SENTRY_DSN = 'https://abc@o1.ingest.de.sentry.io/42'
    expect(await reportError('x', new Error('e'), (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toBe(false)
    delete process.env.SENTRY_DSN
  })
})

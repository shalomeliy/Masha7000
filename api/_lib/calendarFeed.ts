import { createHmac, timingSafeEqual } from 'node:crypto'
import type { StoredShift } from './v1/normalize.js'

// The worker's calendar feed (docs: HANDOFF "calendar link"). One iCalendar (ICS) file per worker that
// Google Calendar, iPhone Calendar and Outlook subscribe to: the worker's own shifts only, refreshed by
// the calendar app by itself. No I/O here; the route is api/_lib/routes/calendar.ts.
// Privacy: an event holds the place, the job description and the hours. Never other workers, phones or ids.

export interface ShiftHours {
  id: string
  startTime?: string // "07:00"
  endTime?: string // "16:00"
  endsNextDay?: boolean
  thenJob?: boolean // "לינה": the crew sleeps away; the event says where
}

const TZ = 'Asia/Jerusalem'
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

/** Today in Israel, YYYY-MM-DD. */
export const israelDay = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now)

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
/** Israel's offset from UTC (ms) at this instant: +2h in winter, +3h in summer. */
function offsetAt(ts: number): number {
  const parts = clock.formatToParts(new Date(ts))
  const at = (t: string) => Number(parts.find((p) => p.type === t)!.value)
  return Date.UTC(at('year'), at('month') - 1, at('day'), at('hour'), at('minute')) - Math.floor(ts / 60_000) * 60_000
}

/** An Israel wall-clock moment (date + HH:mm) as a UTC ICS time: 20261224T050000Z. */
export function israelToUtc(date: string, time: string): string {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const wall = Date.UTC(y, mo - 1, d, h, mi)
  const utc = wall - offsetAt(wall - offsetAt(wall))
  return new Date(utc).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

const compact = (date: string) => date.replaceAll('-', '')

export interface Event {
  uid: string
  summary: string
  description: string
  location: string
  /** All-day: DATE values (end exclusive). Timed: UTC date-times. */
  allDay: boolean
  start: string
  end: string
}

/** "לינה: <place>, אושרה" or "לינה: עדיין לא אושרה". */
export function lodgingLine(l: { place?: string; approved?: boolean } | undefined): string {
  const place = (l?.place ?? '').replace(/\s+/g, ' ').trim()
  const state = l?.approved === true ? 'אושרה' : 'עדיין לא אושרה'
  return `לינה: ${place ? `${place}, ${state}` : state}`
}

/** The hours of a shift in Israel time: the job's own (urgent), else the type's, with the manager's start time first. None = all day. */
export function hoursOf(shift: StoredShift, kinds: ShiftHours[]): { startTime?: string; endDate: string; endTime?: string } {
  const def = kinds.find((k) => k.id === shift.shiftDefinitionId)
  let startTime: string | undefined
  let endDate = shift.date
  let endTime: string | undefined
  if (shift.urgent && shift.startTime && HHMM.test(shift.startTime)) {
    startTime = shift.startTime
    endDate = shift.endDate && /^\d{4}-\d{2}-\d{2}$/.test(shift.endDate) ? shift.endDate : addDays(shift.date, 1)
    endTime = shift.endTime && HHMM.test(shift.endTime) ? shift.endTime : '16:00'
  } else if (def?.startTime && def.endTime && HHMM.test(def.startTime) && HHMM.test(def.endTime)) {
    startTime = shift.startTime && HHMM.test(shift.startTime) ? shift.startTime : def.startTime
    endTime = def.endTime
    if (def.endsNextDay || def.endTime <= startTime) endDate = addDays(shift.date, 1)
  }
  return { startTime, endDate, endTime }
}

/** The shift as a calendar event, or null when it has no place in the worker's calendar. */
export function eventOf(shift: StoredShift, kinds: ShiftHours[]): Event | null {
  const def = kinds.find((k) => k.id === shift.shiftDefinitionId)
  const { startTime, endDate, endTime } = hoursOf(shift, kinds)
  const place = shift.location.replace(/\s+/g, ' ').trim()
  // Same words as src/lib/lodging.ts lodgingText (calendarFeed.test.ts checks the line).
  const sleep = !shift.urgent && def?.thenJob ? lodgingLine(shift.lodging) : ''
  const base = { uid: `${shift.id}@smartshift`, summary: place ? `משמרת: ${place}` : 'משמרת', description: [shift.jobDescription.trim(), sleep].filter(Boolean).join('\n'), location: place }
  if (!startTime || !endTime) return { ...base, allDay: true, start: compact(shift.date), end: compact(addDays(shift.date, 1)) }
  return { ...base, allDay: false, start: israelToUtc(shift.date, startTime), end: israelToUtc(endDate, endTime) }
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** RFC 5545 folding: lines of at most 75 bytes, never inside a UTF-8 character. */
function fold(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const n = Buffer.byteLength(ch)
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ch
      bytes = n
    } else {
      cur += ch
      bytes += n
    }
  }
  out.push(cur)
  return out.map((l, i) => (i ? ` ${l}` : l))
}

export function buildIcs(name: string, events: Event[], now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SmartShift//Worker calendar//HE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`,
    `X-WR-TIMEZONE:${TZ}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ]
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`)
    lines.push(e.allDay ? `DTSTART;VALUE=DATE:${e.start}` : `DTSTART:${e.start}`, e.allDay ? `DTEND;VALUE=DATE:${e.end}` : `DTEND:${e.end}`)
    lines.push(`SUMMARY:${esc(e.summary)}`)
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`)
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`)
    lines.push('TRANSP:OPAQUE', 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.flatMap(fold).join('\r\n') + '\r\n'
}

// The feed link: team.worker.epoch.signature, signed by the server's key. The team comes from the
// signed token (the server made it), never from an unsigned request value. The epoch is in the team's
// calendar record: closing the link or "new links" changes it and every old link stops at once.

const b64 = (s: string) => Buffer.from(s).toString('base64url')
const sign = (keyB64: string, body: string) => createHmac('sha256', Buffer.from(keyB64, 'base64')).update(`cal|${body}`).digest('base64url')

export function makeFeedToken(keyB64: string, teamId: string, workerId: string, epoch: string): string {
  const body = `${teamId}.${b64(workerId)}.${epoch}`
  return `${body}.${sign(keyB64, body)}`
}

export function readFeedToken(keyB64: string, token: unknown): { teamId: string; workerId: string; epoch: string } | null {
  if (typeof token !== 'string' || token.length > 300) return null
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [teamId, w, epoch, sig] = parts
  const expect = sign(keyB64, `${teamId}.${w}.${epoch}`)
  const a = Buffer.from(sig)
  const b = Buffer.from(expect)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const workerId = Buffer.from(w, 'base64url').toString()
  return workerId ? { teamId, workerId, epoch } : null
}

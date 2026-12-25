import type { FeedbackMail } from './feedback.js'
import { sha256url } from './crypto.js'
import type { StoredShift, StoredWorker } from './v1/normalize.js'

// The automatic trigger (see demo/spec-v1.2.html, section 6): once each morning a scheduled call (Vercel cron,
// vercel.json "crons") builds the daily report for every team that turned "שליחת הדוח" on in Settings, and
// emails it to the team's owner. Free: no model, no paid service but the mail (Resend free tier).
// api/ cannot import src/, so the small rules below are copies of src/lib/dailyReport.ts (scheduleOf,
// reportDay) and src/lib/certExpiry.ts (expiryState); morningReport.test.ts runs both on the same input.
//
// Plain text only; worker names yes, phones / ids / addresses never.

export const EXPIRY_WARN_DAYS = 30
const MAX_LINES = 20
const KEEP_CLAIM_SECONDS = 3 * 86_400

export type Frequency = 'daily' | 'workdays' | 'weekly'
export interface Schedule {
  on: boolean
  frequency: Frequency
  weekday: number // 0 = Sunday
}

/** The saved schedule (settings.json `dailyReport`), off unless the manager turned it on. */
export function scheduleOf(settings: unknown): Schedule {
  const saved = ((settings as { dailyReport?: Partial<Schedule> } | null)?.dailyReport ?? {}) as Partial<Schedule>
  return {
    on: saved.on === true,
    frequency: saved.frequency === 'workdays' || saved.frequency === 'weekly' ? saved.frequency : 'daily',
    weekday: typeof saved.weekday === 'number' && saved.weekday >= 0 && saved.weekday <= 6 ? saved.weekday : 0,
  }
}

/** Is this day (0 = Sunday) one of the report's days. Workdays = Sunday to Thursday. */
export const reportDay = (s: Schedule, weekday: number) =>
  s.frequency === 'daily' || (s.frequency === 'workdays' ? weekday <= 4 : weekday === s.weekday)

/** Today's date in Israel, YYYY-MM-DD: the cron fires in UTC, the manager's day is Israel's. */
export const israelToday = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now)

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
const dm = (date: string) => `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}`
const flat = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim()

export interface CertInfo {
  id: string
  name: string
  noExpiry?: boolean
}

export interface TeamData {
  settings: unknown
  workers: StoredWorker[]
  certifications: CertInfo[]
  /** Shifts from today to the day after tomorrow. */
  shifts: StoredShift[]
  /** Ids of the shift types that are "לינה" (`thenJob`): their jobs also need a place to sleep, confirmed. */
  lodgingKindIds?: string[]
  /** False: the team turned "תוקף הסמכות" or certifications off, so expiry is not reported. */
  certExpiry: boolean
}

export interface Report {
  certs: string[]
  gaps: string[]
  tomorrow: string[]
}

export const isEmpty = (r: Report) => !r.certs.length && !r.gaps.length && !r.tomorrow.length

/** "expired" until yesterday, "soon" within EXPIRY_WARN_DAYS, otherwise null (same as src/lib/certExpiry.ts). */
export function expiryState(until: string | undefined, today: string): 'expired' | 'soon' | null {
  if (!until) return null
  if (until < today) return 'expired'
  return until <= addDays(today, EXPIRY_WARN_DAYS) ? 'soon' : null
}

/** What the morning mail says: expiring certifications, jobs without a full crew, tomorrow's jobs. */
export function buildReport(data: TeamData, today: string): Report {
  const tomorrow = addDays(today, 1)
  const soon = new Set([tomorrow, addDays(today, 2)])
  const open = data.shifts.filter((s) => !s.closure).sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '99:99').localeCompare(b.startTime || '99:99'))
  const place = (s: StoredShift) => flat(s.location) || 'ללא מיקום'

  const certs: { rank: string; text: string }[] = []
  if (data.certExpiry)
    for (const w of data.workers.filter((x) => x.status !== 'inactive'))
      for (const id of w.certificationIds) {
        const cert = data.certifications.find((c) => c.id === id)
        const until = w.certExpiry?.[id]
        const state = cert && !cert.noExpiry ? expiryState(until, today) : null
        if (!cert || !until || !state) continue
        const name = flat(`${w.firstName} ${w.lastName}`)
        certs.push({ rank: `${state === 'expired' ? 0 : 1}${until}`, text: `${name}: ${flat(cert.name)} ${state === 'expired' ? 'פג תוקף' : 'התוקף נגמר'} ב-${dm(until)}.${until.slice(0, 4)}` })
      }

  const gaps = open
    .filter((s) => soon.has(s.date))
    .flatMap((s) => {
      // shortcut: counts places against crew size, not by matching certifications (the app's augmenting-path check); upgrade if a mail ever hides a cert gap.
      const missing = s.staffing.length - s.crew.length
      const problem = !s.crew.length ? 'אין אף עובד משובץ' : missing === 1 ? 'חסר עובד אחד' : missing > 1 ? `חסרים ${missing} עובדים` : ''
      // Same rule as src/lib/dailyReport.ts: a "לינה" job with no place, or not confirmed yet.
      const sleep = !s.urgent && s.shiftDefinitionId && data.lodgingKindIds?.includes(s.shiftDefinitionId) ? [...(s.lodging?.place?.trim() ? [] : ['אין מקום לינה']), ...(s.lodging?.approved === true ? [] : ['הלינה עוד לא אושרה'])] : []
      const all = [...(problem ? [problem] : []), ...sleep]
      return all.length ? [`${s.date === tomorrow ? 'מחר' : dm(s.date)} ב${place(s)}: ${all.join(', ')}`] : []
    })

  const jobs = open
    .filter((s) => s.date === tomorrow)
    .map((s) => `${place(s)}${s.startTime ? ` ${s.startTime}` : ''}: ${s.crew.length}${s.staffing.length ? ` מתוך ${s.staffing.length}` : ''} משובצים`)

  return { certs: certs.sort((a, b) => a.rank.localeCompare(b.rank)).map((c) => c.text), gaps, tomorrow: jobs }
}

const section = (title: string, lines: string[]) =>
  lines.length ? [title, ...lines.slice(0, MAX_LINES).map((l) => `- ${l}`), ...(lines.length > MAX_LINES ? [`- ועוד ${lines.length - MAX_LINES}`] : []), ''] : []

export function morningMail(report: Report, to: string, from: string, today: string): FeedbackMail {
  const count = report.certs.length + report.gaps.length
  const text = [
    `בוקר טוב. הדוח של SmartShift ל-${dm(today)}.${today.slice(0, 4)}:`,
    '',
    ...section('הסמכות שפג תוקפן או שעומדות לפוג (עד 30 יום):', report.certs),
    ...section('עבודות בלי צוות מלא (מחר ומחרתיים):', report.gaps),
    ...section('העבודות של מחר:', report.tomorrow),
    '---',
    'נשלח אוטומטית כל בוקר כי "שליחת הדוח" דלוקה: הגדרות > עבודות ושיבוץ > דוח יומי. לכיבוי, מכבים שם.',
  ].join('\n')
  return { from, to: [to], reply_to: to, subject: count ? `SmartShift - דוח בוקר: ${count} דברים לטפל` : 'SmartShift - דוח בוקר: הכל מסודר, העבודות של מחר', text }
}

/** The cron call's secret: Vercel sends `Authorization: Bearer <CRON_SECRET>`. Hashed first so the compare takes the same time. */
export async function cronAuthorized(req: Request, secret: string): Promise<boolean> {
  if (!secret) return false
  const [a, b] = await Promise.all([sha256url(req.headers.get('authorization') ?? ''), sha256url(`Bearer ${secret}`)])
  return a === b
}

export interface TeamTarget {
  id: string
  /** Who gets the mail: the team's owner. */
  to: string
}

export interface Io {
  teams(): Promise<TeamTarget[]>
  /** The team's data, or null when its Drive is not connected. */
  load(team: TeamTarget, today: string): Promise<TeamData | null>
  /** True when this call got the (team, day) first: one mail per team per day, even if the cron fires twice. */
  claim(key: string, seconds: number): Promise<boolean>
  release(key: string): Promise<void>
  send(mail: FeedbackMail): Promise<boolean>
  /** Errors go here (Sentry); never throws. */
  fail(stage: string, e: unknown): Promise<void>
}

export interface RunResult {
  date: string
  teams: number
  sent: number
  failed: number
  skipped: { off: number; notToday: number; noDrive: number; clean: number; already: number }
}

/** One morning run for every team. A team that fails never stops the others. */
export async function runMorningReport(from: string, now: Date, io: Io): Promise<RunResult> {
  const today = israelToday(now)
  const out: RunResult = { date: today, teams: 0, sent: 0, failed: 0, skipped: { off: 0, notToday: 0, noDrive: 0, clean: 0, already: 0 } }
  let teams: TeamTarget[]
  try {
    teams = await io.teams()
  } catch (e) {
    await io.fail('teams', e)
    return { ...out, failed: 1 }
  }
  out.teams = teams.length
  for (const team of teams) {
    let key = ''
    try {
      const data = await io.load(team, today)
      if (!data) {
        out.skipped.noDrive++
        continue
      }
      const schedule = scheduleOf(data.settings)
      if (!schedule.on) {
        out.skipped.off++
        continue
      }
      if (!reportDay(schedule, weekdayOf(today))) {
        out.skipped.notToday++
        continue
      }
      const report = buildReport(data, today)
      if (isEmpty(report)) {
        out.skipped.clean++
        continue
      }
      key = `morning:${team.id}:${today}`
      if (!(await io.claim(key, KEEP_CLAIM_SECONDS))) {
        out.skipped.already++
        continue
      }
      if (await io.send(morningMail(report, team.to, from, today))) out.sent++
      else {
        await io.release(key) // so a manual run later today can still send it
        out.failed++
        await io.fail('send', new Error('mail refused'))
      }
    } catch (e) {
      out.failed++
      if (key) await io.release(key)
      await io.fail('team', e)
    }
  }
  return out
}

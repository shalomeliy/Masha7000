import { type AppData, type Proposal, normalizeProposal } from '../assistant'
import { continueDates } from '../freeDates'
import type { Vehicle } from '../../types/models'
import { CAR_WORD, carText } from '../vehicleRef'
import { dayText, JOB_VERBS, NEW_WORDS, OTHER_JOB, ASSIGN, words, bare, said, NOT_DESCRIPTION, WORK_START, NOT_CREW, clean } from './words'
import type { PendingJob, Learned, Local } from './types'
import { QUESTIONS, missingOf } from './jobFields'
import { type Found, find } from './find'
import { isCar, carAnswer } from './carAnswer'

// Places of two words: towns ("באר שבע", "קרית גת") and named sites ("קניון הדרים", "תחנת הכוח").
const TOWN_FIRST = /^(?:קניון|תחנת|מרכז|אזור|פארק|מתחם|בניין|נמל|כביש|מחלף|צומת|רחוב|שכונת|מפעל|חוות|קיבוץ|מושב|מושבת|באר|קרית|קריית|בית|מצפה|ראש|תל|כפר|נווה|גבעת|רמת|מעלה|אור|עין|מגדל|נוף|שדה|פתח|ראשון|נס|גן|יד|מבשרת|זכרון|אבן|קצרין|רמת)$/

/** " רכב 678, סיטרואן ברלינגו.": the vehicle as every read-back says it (the user's rule, 2026-11-15). */
const carLine = (d: AppData, id: string | undefined) => {
  const v = id ? (d.vehicles ?? []).find((x) => x.id === id) : undefined
  return v ? ` רכב ${carText(v)}.` : ''
}

export function jobProposal(job: PendingJob['job'], d: AppData, now: Date, note = ''): Proposal {
  const kind = d.shiftDefinitions.find((s) => s.id === job.shiftKindId)?.name ?? ''
  const staff = job.staffing.map((s) => {
    const cert = s.certificationIds?.length ? (d.certifications.find((c) => c.id === s.certificationIds![0])?.name ?? '') : ''
    const r = cert || (s.count === 1 ? 'עובד אחד' : 'עובדים')
    return s.count === 1 ? r : `${s.count} ${r}`
  })
  const at = job.startTime ? ` משעה ${job.startTime}` : ''
  const when = job.date ? `${kind ? `${kind} ` : ''}${dayText(job.date, now)}${at}` : `${kind ? `${kind}, ` : 'בלי סוג משמרת, '}בלי תאריך${at}, לרשימת לשיבוץ`
  const parts = [when, job.location ? `ב${job.location}` : '', job.jobDescription].filter(Boolean)
  const named = (job.crew ?? []).map((id) => d.workers.find((w) => w.id === id)).filter(Boolean).map((w) => `${w!.firstName} ${w!.lastName}`.trim())
  const others = job.crew?.length ? job.staffing.slice(0, -1) : job.staffing
  const staffOthers = job.crew?.length ? staff.slice(0, -1) : staff
  const need = named.length ? ` עם ${named.join(' ו')}${others.length ? `, ועוד ${staffOthers.join(' ו')}` : ''}.` : staff.length ? ` צריך ${staff.join(' ו')}.` : ''
  const summary = `${note ? `${note} ` : ''}עבודה חדשה: ${parts.join(', ')}.${need}${carLine(d, job.vehicleId)}${job.autoAssign ? ' ואשבץ אנשים.' : ''} לאשר, או שיש עוד תיקון?`
  return {
    ...normalizeProposal({}),
    summary,
    jobs: [{ ...job, staffing: job.staffing.map((s) => ({ ...s, certificationIds: s.certificationIds ?? [] })), workKindIds: [], note: '', nextJob: { location: '', jobDescription: '' }, crew: (job.crew ?? []).map((workerId) => ({ workerId })), vehicleId: job.vehicleId ?? '', startTime: job.startTime ?? '' }],
  }
}

/** "תכניס לי עבודה", "עבודה חדשה", or the action words of a learned example. */
export function jobSaid(f: Found, text: string, L: Learned): boolean {
  if (words(text).some((w) => OTHER_JOB.test(w))) return false
  const rest = f.rest.map(bare)
  if (said(L.job.words, rest.filter((w) => !ASSIGN.test(w)))) return true
  // "משמרת" opens one too (a team with shifts by hours: "תפתח משמרת ערב מחר").
  return words(text).some((w) => /^ו?(?:עבוד[הת]|משמרת)$/.test(w)) && f.rest.some((w, k) => JOB_VERBS.has(w) || JOB_VERBS.has(rest[k]) || NEW_WORDS.has(w))
}
/** A word that belongs to "open a job" itself, not to its details. */
export const isJobWord = (w: string, b: string, L: Learned) =>
  JOB_VERBS.has(w) || JOB_VERBS.has(b) || NEW_WORDS.has(b) || b === 'עבודה' || b === 'משמרת' || ASSIGN.test(b) || L.job.words.some((x) => x.includes(b))

/** A new job said the way a learned one was. */
export function learnedJob(text: string, d: AppData, L: Learned, now: Date, startTime = ''): Local {
  const f = find(text, d, L.aliases, now, L.protect)
  if (!jobSaid(f, text, L)) return null
  // Workers named for the job (templates layer 2, 2026-11-30): "אני צריך את אלי שם", "עם דני ויוסי".
  // Only with a day, never with "not" or "instead of", and with a count of others only after "עוד".
  const named = f.workerIds.length || f.unsure.length
  if (named) {
    const ws = words(text)
    if (!f.date || ws.some((w) => NOT_CREW.test(w)) || f.unsure.length > 1) return null
    if (f.staffing.length && !ws.some((w) => /^ו?עוד$/.test(w))) return null
    if (f.unsure.length) {
      const u = f.unsure[0]
      const names = u.ids.map((id) => d.workers.find((x) => x.id === id)!).map((w) => `${w.firstName} ${w.lastName}`.trim())
      return { kind: 'which', question: `למי התכוונת, ${names.length === 2 ? names.join(' או ') : `${names.slice(0, -1).join(', ')} או ${names[names.length - 1]}`}?`, pending: { text, at: u.at, n: u.n, ids: u.ids } }
    }
  }
  // "רכב" with no vehicle after it ("צריך רכב"): Claude.
  if (f.rest.some((w) => CAR_WORD.test(w))) return null
  const rest = f.rest.map(bare)
  const unknownAt = f.restAt.filter((_, k) => !isJobWord(f.rest[k], rest[k], L))
  let description = f.description ?? ''
  let location = f.location ?? ''
  if (unknownAt.length) {
    // Unexplained words in runs: at most one place not in the lists (said with ב: a town, a name, a number,
    // or a name and a number: "בירוחם", "בבאר שבע", "ב-556", "בערד 17") and one description.
    const ws = words(text)
    const runs: string[][] = []
    unknownAt.forEach((at, k) => (k > 0 && at === unknownAt[k - 1] + 1 ? runs[runs.length - 1].push(ws[at]) : runs.push([ws[at]])))
    // A question or another action is neither: Claude.
    if (runs.flat().some((w) => NOT_DESCRIPTION.test(w) || NOT_DESCRIPTION.test(bare(w)))) return null
    const pieces: string[][] = []
    for (const r of runs) {
      const first = r[0]
      if (!location && first === 'ב' && /^\d+$/.test(r[1] ?? '')) {
        // "ב 1301": a place that is a number, said apart from its ב.
        location = r[1]
        if (r.length > 2) pieces.push(r.slice(2))
      } else if (!location && /^ב-?(?=.{2,})/.test(first) && !WORK_START.test(first)) {
        // The place: the word after ב, a second word of a two-word town, then any numbers after it.
        let n = 1
        if (TOWN_FIRST.test(bare(first)) && r.length > 1 && !/^\d+$/.test(r[1])) n = 2
        while (n < r.length && /^\d+$/.test(r[n])) n++
        location = [first.replace(/^ב-?/, ''), ...r.slice(1, n)].join(' ')
        if (n < r.length) pieces.push(r.slice(n))
      } else pieces.push(r)
    }
    // Numbers not tied to a place, two descriptions, or one next to a known job type: Claude.
    if (pieces.flat().some((w) => /\d/.test(w)) || pieces.length > 1 || (pieces.length && description)) return null
    if (pieces.length) description = pieces[0].join(' ')
  }
  // With one kind of job only, that is the kind.
  const kind = f.shiftKindId ?? (d.shiftDefinitions.length === 1 ? d.shiftDefinitions[0].id : '')
  // The vehicle it goes out with: one, or the app asks which (or says there is none).
  let car: { vehicle: Vehicle; note: string } | null = null
  if (f.vehicle) {
    const a = carAnswer(text, f.vehicle, d)
    if (!isCar(a)) return a
    car = a
  }
  const job = {
    date: f.date ?? '',
    shiftKindId: kind,
    location,
    jobDescription: description,
    staffing: f.staffing.map((x) => ({ count: x.count, ...(x.certId ? { certificationIds: [x.certId] } : {}) })),
    autoAssign: rest.some((w) => ASSIGN.test(w)),
    ...(car ? { vehicleId: car.vehicle.id } : {}),
    ...(startTime ? { startTime } : {}),
    ...(f.workerIds.length ? { crew: f.workerIds } : {}),
  }
  // Each named worker takes a place of his own, on top of the others counted ("אלי ועוד שני מטפסים").
  if (job.crew) job.staffing = [...job.staffing, { count: job.crew.length }]
  const missing = missingOf(job)
  if (missing.length) return { kind: 'ask', question: QUESTIONS[missing[0]](d), pending: { job, missing, ...(car?.note ? { note: car.note } : {}) } }
  return { kind: 'propose', proposal: jobProposal(job, d, now, car?.note) }
}

// "לא יודע", "עוד לא ידוע", "תשאיר פתוח", "אין לי מושג": the manager does not know this detail yet.
const OPEN_WORDS = new Set(
  'אני עוד עדיין כרגע בינתיים זה את תשאיר השאר תשאירי לא יודע יודעים ידוע פתוח ריק אין לי מושג ככה כך נראה נחליט אחר אחכ מתי אם או משנה בלי סוג תבנית גם תשים שם עבודה משמרת'.split(' '),
)
const OPEN_CORE = /(?:לא יודע|לא ידוע|תשאיר|השאר|פתוח|אין לי מושג|לא משנה|נחליט אחר)/
function isOpenAnswer(text: string): boolean {
  const t = clean(text)
  const kinds = (w: string) => /^(?:יום|לילה|לינה)$/.test(w)
  return OPEN_CORE.test(t) && words(t).every((w) => OPEN_WORDS.has(w) || OPEN_WORDS.has(bare(w)) || kinds(w) || kinds(bare(w)))
}

/** The answer to a question about a missing detail of a job being opened here. */
export function continueJob(text: string, p: PendingJob, d: AppData, L: Learned, now: Date): Local {
  const field = p.missing[0]
  const f = find(text, d, L.aliases, now, L.protect)
  const job = { ...p.job }
  let note = p.note ?? ''
  let kindOpen = Boolean(p.kindOpen)
  if (f.workerIds.length || f.unsure.length) return null
  if (field === 'shiftKindId' && !job.date && isOpenAnswer(text)) {
    // "לא יודע", "תשאיר פתוח": saved to לשיבוץ without a kind (the user's request, 2026-11-08).
    kindOpen = true
  } else if (field === 'jobDescription' && !f.description) {
    const t = clean(text)
    if (!t || f.date || f.location || f.staffing.length || f.vehicle) return null
    job.jobDescription = t
  } else {
    if (f.rest.length) return null // something more than the answer: Claude
    if (f.date) job.date = f.date
    if (f.shiftKindId) job.shiftKindId = f.shiftKindId
    if (f.location) job.location = f.location
    if (f.description) job.jobDescription = f.description
    if (f.staffing.length) job.staffing = f.staffing.map((x) => ({ count: x.count, ...(x.certId ? { certificationIds: [x.certId] } : {}) }))
    if (f.vehicle) {
      const a = carAnswer(text, f.vehicle, d)
      if (!isCar(a)) return null // a vehicle not clear in an answer: Claude, with all that was said
      job.vehicleId = a.vehicle.id
      note = a.note || note
    }
  }
  const missing = missingOf(job, kindOpen)
  if (missing.length && missing[0] === field) return null // the answer did not answer: Claude
  if (p.pinned) return continueDates(job, missing, p.pinned, d, now)
  if (missing.length) return { kind: 'ask', question: QUESTIONS[missing[0]](d), pending: { job, missing, kindOpen, ...(note ? { note } : {}) } }
  return { kind: 'propose', proposal: jobProposal(job, d, now, note) }
}

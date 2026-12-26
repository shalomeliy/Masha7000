import { type AppData, normalizeProposal } from '../assistant'
import type { Edits } from '../assistantEdits'
import { nameDistance } from '../nameMatch'
import { solve } from '../solvers'
import { plus, words, bare, dayText, said, COMMON, isValue } from './words'
import type { Learned, Local } from './types'
import { find } from './find'

/** "יוסי חולה היום", said the way a learned one was: mark sick, and offer a replacement when he is in a job. */
/** "<worker> חולה <when>": the change to his card and how it is said, or null when the sentence is more than that. */
export function sickPlan(text: string, d: AppData, L: Learned, now: Date): { workerId: string; extra: Edits; sickText: string; from: string; until: string } | null {
  const f = find(text, d, L.aliases, now, L.protect)
  if (f.workerIds.length !== 1 || f.location || f.staffing.length || f.shiftKindId || f.description || f.vehicle) return null
  const rest = f.rest.map(bare)
  if (!said(L.sick.words, rest)) return null
  const action = new Set(L.sick.words.flat())
  if (rest.some((w) => !action.has(w))) return null
  if (L.sick.needsDate && !f.date) return null
  const today = plus(now, 0)
  const until = f.date ?? today
  if (until < today) return null
  // "חולה מחר" (a day ahead, not "עד מחר"): an absence on that day; he still works today.
  const ahead = until > today && !words(text).some((w) => /^ו?עד(?:-|$)/.test(w))
  const from = ahead ? until : today
  const w = d.workers.find((x) => x.id === f.workerIds[0])!
  const name = `${w.firstName} ${w.lastName}`.trim()
  const extra: Edits = {
    editJobs: [],
    setCrews: [],
    closeJobs: [],
    deleteJobIds: [],
    editWorkers: ahead ? [] : [{ workerId: w.id, mobilePhone: '', addCertificationIds: [], removeCertificationIds: [], status: 'sick', sickUntil: until }],
    addConstraints: ahead ? [{ workerId: w.id, from: until, to: until, nightsOnly: false, note: 'מחלה', kind: '' }] : [],
  }
  const sickText = ahead ? `${name} חולה ${dayText(until, now)}` : `${name} חולה עד ${until === today ? 'היום' : dayText(until, now).replace(/^ביום /, 'יום ')}`
  return { workerId: w.id, extra, sickText, from, until }
}

/**
 * "<name> חולה" where the name is not one worker: about equally close to two or more, the app asks which;
 * close to none, it says there is no such worker (never a wild guess). Null when the sentence is more than that.
 */
function sickWho(text: string, d: AppData, L: Learned, now: Date): Local {
  const f = find(text, d, L.aliases, now, L.protect)
  if (f.workerIds.length || f.location || f.staffing.length || f.shiftKindId || f.description || f.vehicle || f.unsure.length > 1) return null
  const rest = f.rest.map(bare)
  if (!said(L.sick.words, rest)) return null
  const action = new Set(L.sick.words.flat())
  const other = f.restAt.filter((_, k) => !action.has(rest[k]))
  const name = (id: string) => {
    const w = d.workers.find((x) => x.id === id)!
    return `${w.firstName} ${w.lastName}`.trim()
  }
  if (f.unsure.length === 1 && !other.length) {
    const u = f.unsure[0]
    const names = u.ids.map(name)
    const list = names.length === 2 ? names.join(' או ') : `${names.slice(0, -1).join(', ')} או ${names[names.length - 1]}`
    return { kind: 'which', question: `למי התכוונת, ${list}?`, pending: { text, at: u.at, n: u.n, ids: u.ids } }
  }
  // A name of one or two words (first, or first and last) that is no worker: the closest ones are offered
  // to pick from, or it says there is none like it (the owner, 2026-11-23). Never a guess.
  const together = other.length === 2 && other[1] === other[0] + 1
  if (!f.unsure.length && (other.length === 1 || together)) {
    const ws = words(text)
    const said1 = other.map((i) => ws[i])
    if (said1.some((x) => x.length < 2 || COMMON.has(x) || COMMON.has(bare(x)) || isValue(x))) return null
    const heard = said1.join(' ')
    const near = nearWorkers(said1, d)
    if (near.length) {
      const names = near.map(name)
      const list = names.length === 1 ? names[0] : names.length === 2 ? names.join(' או ') : `${names.slice(0, -1).join(', ')} או ${names[names.length - 1]}`
      return { kind: 'which', question: `לא מצאתי עובד בשם ${heard}. אולי התכוונת ל${list}?`, pending: { text, at: other[0], n: other.length, ids: near } }
    }
    return { kind: 'say', text: `לא מצאתי עובד בשם ${heard}, ואין ברשימה שם דומה. אפשר לומר שוב, עם השם כמו שהוא ברשימת העובדים.` }
  }
  return null
}

/** Up to three workers whose name is near the words said, closest first: for "אולי התכוונת ל...". */
export function nearWorkers(said1: string[], d: AppData): string[] {
  const score = (x: { firstName: string; lastName: string }) => {
    const first = Math.min(nameDistance(said1[0], x.firstName), nameDistance(bare(said1[0]), x.firstName))
    if (said1.length === 1) return Math.min(first, x.lastName ? nameDistance(said1[0], x.lastName) : Infinity)
    return first + (x.lastName ? nameDistance(said1[1], x.lastName) : 1)
  }
  const room = said1.length === 1 ? 1.5 : 2.5
  return d.workers
    .map((x) => ({ id: x.id, s: score(x) }))
    .filter((r) => r.s <= room)
    .sort((a, b) => a.s - b.s)
    .slice(0, 3)
    .map((r) => r.id)
}

export function learnedSick(text: string, d: AppData, L: Learned, now: Date): Local {
  const plan = sickPlan(text, d, L, now)
  if (!plan) return sickWho(text, d, L, now)
  const { extra, sickText, from, until } = plan
  const w = d.workers.find((x) => x.id === plan.workerId)!
  // Jobs he is in, from today to the last sick day.
  const jobs = d.shifts.filter((s) => !s.closure && s.date >= from && s.date <= until && s.crew.some((c) => c.workerId === w.id)).sort((a, b) => a.date.localeCompare(b.date))
  if (jobs.length) {
    const job = jobs[0]
    const options = solve(d, { kind: 'missing', shiftId: job.id, workerIds: [w.id] })
    const more = jobs.length > 1 ? ` יש לו עוד ${jobs.length - 1} עבודות עד שיחזור, נטפל בהן אחר כך.` : ''
    const where = `${w.firstName} משובץ ${dayText(job.date, now)} בעבודה ב${job.location}.`
    if (options.length) {
      const o = options[0]
      return { kind: 'advise', spoken: `${where} ${o.title}: ${o.actions.join(', ')}. לעשות את זה, או פתרון אחר?${more}`, options, extra, extraText: sickText }
    }
    return {
      kind: 'propose',
      proposal: { ...normalizeProposal({}), ...extra, summary: `${sickText}. ${where} לא מצאתי מחליף פנוי, אפשר לטפל בזה ביומן.${more} לאשר, או שיש עוד תיקון?` },
    }
  }
  return { kind: 'propose', proposal: { ...normalizeProposal({}), ...extra, summary: `${sickText}. הוא לא משובץ לעבודה בימים האלה. לאשר, או שיש עוד תיקון?` } }
}

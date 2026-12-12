import type { AppData, Proposal } from './assistant'
import { normalizeProposal } from './assistant'
import { NO_EDITS } from './assistantEdits'
import { bare, dayText, FILLER, OTHER_JOB, plus, words } from './free/words'
import type { Learned, Local } from './free/types'
import { find } from './freeCommands'
import type { AbsenceKind, ShiftRecord } from '../types/models'

// Templates, layer 2 (the owner, 2026-11-30; docs/specs/voice-templates.md): three more actions done
// here, free, the way the log shows they are said. Each reads its slots anywhere in the sentence;
// a word it cannot explain sends the sentence to Claude, as everywhere in the free path.
//  - an absence: "תכניס אילוץ מנחם כהן מחר בחופש", "יוסי במילואים מיום ראשון עד חמישי", "דני לא יכול מחר"
//  - closing a job (day or night): "תסגור את העבודה באילת, הסתיימה", "העבודה של אתמול בערד נדחתה", "העבודה של היום בחולון בוטלה"
//  - a worker into a job that exists: "תשבץ את אלי שרבי לעבודה של היום בחולון"

const ASK_END = 'לאשר, או שיש עוד תיקון?'
const fullName = (d: AppData, id: string) => {
  const w = d.workers.find((x) => x.id === id)
  return w ? `${w.firstName} ${w.lastName}`.trim() : ''
}
const whereOf = (r: { location: string; jobDescription: string }) => r.location || r.jobDescription.split('\n')[0].replace(/^\d+\.\s*/, '')
const which = (d: AppData, text: string, u: { at: number; n: number; ids: string[] }): Local => {
  const names = u.ids.map((id) => fullName(d, id))
  const list = names.length === 2 ? names.join(' או ') : `${names.slice(0, -1).join(', ')} או ${names[names.length - 1]}`
  return { kind: 'which', question: `למי התכוונת, ${list}?`, pending: { text, at: u.at, n: u.n, ids: u.ids } }
}
const propose = (summary: string, edits: Partial<Proposal>): Local => ({ kind: 'propose', proposal: { ...normalizeProposal({}), summary: `${summary} ${ASK_END}`, ...edits } })
// "בלי", "במקום", "לא" before a name: more than this action (Claude).
const NOT_PLAIN = /^(?:ו?אל|ו?בלי|חוץ|מלבד|במקום|בלעדי|ו?תוריד|להוריד|חולה|כחולה)$/
// Words of a request about a job that exists, with no value in them.
const JOB_OK = /^(?:את|ו?ה?עבודה|ו?ל|של|ה|לי|גם|בבקשה|אותה|אותו|ש|שיש|הזו|הזאת|כ)$/

// ---- An absence ----

const KINDS: [RegExp, AbsenceKind][] = [
  [/^ו?[בל]?(?:חופש|חופשה)$/, 'vacation'],
  [/^ו?[בל]?מילואים$/, 'reserve'],
  [/^ו?[בל]?לימודים$/, 'study'],
  [/^ו?[בל]?(?:השתלמות|קורס)$/, 'course'],
]
const KIND_TEXT: Record<AbsenceKind | '', string> = { vacation: 'בחופש', reserve: 'במילואים', study: 'בלימודים', course: 'בהשתלמות', sick: 'במחלה', '': 'לא זמין' }
// "לא יכול", "לא זמין": an ordinary constraint.
const UNAVAILABLE = /^(?:יכול|יכולה|זמין|זמינה|פנוי|פנויה|מגיע|מגיעה|עובד|עובדת)$/
const ABSENCE_OK = /^(?:תכניס|תוסיף|תרשום|תשים|הכנס|הוסף|רשום|שים|אילוץ|ל|את|יהיה|תהיה|הוא|היא|ה|יוצא|יוצאת|רק)$/
const NIGHTS = /^(?:ב?לילות|רק|בלילה)$/

/** Says a date as the start of a range: "ממחר", "מיום ראשון 8.11". */
const fromText = (date: string, now: Date) => `מ${dayText(date, now).replace(/^ב/, '')}`

export function absence(text: string, d: AppData, L: Learned, now: Date): Local {
  let ws = words(text)
  const kinds = new Set<AbsenceKind | ''>()
  const drop = new Set<number>()
  ws.forEach((w, i) => {
    const k = KINDS.find(([re]) => re.test(w))
    if (k) (kinds.add(k[1]), drop.add(i))
    if (w === 'לא' && UNAVAILABLE.test(ws[i + 1] ?? '')) (kinds.add(''), drop.add(i), drop.add(i + 1))
  })
  // "תכניס אילוץ ... בחופש": the word "אילוץ" alone is an ordinary constraint, with a kind it is that kind.
  if (!kinds.size && ws.includes('אילוץ')) kinds.add('')
  if (kinds.size !== 1) return null
  const kind = [...kinds][0]
  // "רק לילות", "בלילות": only night jobs are blocked.
  const nightsOnly = ws.some((w) => /^ב?לילות$/.test(w) || w === 'בלילה')
  ws.forEach((w, i) => nightsOnly && NIGHTS.test(w) && drop.add(i))
  // "מיום ראשון", "ממחר", "מ-15.11": the start of a range.
  ws = ws.map((w) => w.replace(/^מ-?(?=(?:יום|מחר|היום|\d|ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת))/, ''))
  const until = ws.findIndex((w) => /^ו?עד(?:-|$)/.test(w))
  const kept = (from: number, to: number) => ws.slice(from, to).filter((_, k) => !drop.has(from + k))
  const head = until < 0 ? kept(0, ws.length) : kept(0, until)
  let tail = until < 0 ? [] : [...(ws[until].includes('-') ? [ws[until].replace(/^ו?עד-/, '')] : []), ...kept(until + 1, ws.length)]
  // "עד חמישי": a bare day name is the day.
  if (tail.length === 1 && /^(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)$/.test(tail[0])) tail = [`ב${tail[0]}`]
  const f = find(head.join(' '), d, L.aliases, now, L.protect)
  if (f.location || f.staffing.length || f.vehicle || f.description || f.shiftKindId) return null
  if (f.unsure.length === 1 && !f.workerIds.length) return which(d, text, f.unsure[0])
  if (f.workerIds.length !== 1 || f.unsure.length || !f.date) return null
  if (!f.rest.every((w) => ABSENCE_OK.test(w) || ABSENCE_OK.test(bare(w)) || FILLER.has(w))) return null
  let to = f.date
  if (until >= 0) {
    const t = find(tail.join(' '), d, L.aliases, now, L.protect, true)
    if (!t.date || t.rest.length || t.workerIds.length || t.location || t.staffing.length) return null
    to = t.date
    // "מיום ראשון הבא עד חמישי": the end is the first such day after the start.
    while (to < f.date) to = plus(new Date(`${to}T12:00:00`), 7)
  }
  if (f.date < plus(now, 0)) return null
  const workerId = f.workerIds[0]
  const range = to === f.date ? dayText(f.date, now) : `${fromText(f.date, now)} עד ${dayText(to, now).replace(/^ביום /, 'יום ')}`
  // In a job on those days: said now, so the manager can find someone else after the yes.
  const jobs = d.shifts.filter((s) => !s.closure && s.date >= f.date! && s.date <= to && s.crew.some((c) => c.workerId === workerId))
  const busy = jobs.length ? ` שים לב, הוא משובץ ${jobs.map((s) => `בעבודה ב${whereOf(s)} ${dayText(s.date, now)}`).join(' ו')}.` : ''
  const summary = `${fullName(d, workerId)} ${KIND_TEXT[kind]} ${range}${nightsOnly ? ', רק בלילות' : ''}.${busy}`
  return propose(summary, { addConstraints: [{ workerId, from: f.date, to, nightsOnly, note: '', kind }] })
}

// ---- Closing a job ("סטטוס ביצוע"), day or night ----

const CLOSE = /^(?:ו?תסגור|סגור|לסגור|תסגרי)$/
const DONE = /^(?:ו?כ?(?:הסתיימה|הסתיים|בוצעה|בוצע|נגמרה|נגמר|הושלמה|סיימנו|גמרנו|סגורה))$/
const POSTPONED = /^(?:ו?כ?(?:נדחתה|נדחה|נדחית))$/
const CANCELLED = /^(?:ו?כ?(?:בוטלה|בוטל|התבטלה|התבטל|מבוטלת|מבוטל))$/
const PARTIAL = /^(?:ו?כ?(?:חלקית|בחלקה))$/

export function closeJob(text: string, d: AppData, L: Learned, now: Date): Local {
  let ws = words(text)
  if (!ws.some((w) => OTHER_JOB.test(w))) return null
  const outcomes = new Set<'done' | 'partial' | 'postponed' | 'cancelled'>()
  // "לא בוצעה" is not done.
  ws.forEach((w, i) => {
    if (PARTIAL.test(w)) outcomes.add('partial')
    else if (CANCELLED.test(w)) outcomes.add('cancelled')
    else if (POSTPONED.test(w) || (w === 'לא' && DONE.test(ws[i + 1] ?? ''))) outcomes.add('postponed')
    else if (DONE.test(w) && ws[i - 1] !== 'לא') outcomes.add('done')
  })
  // "בוצעה חלקית": partial.
  if (outcomes.has('partial')) outcomes.delete('done')
  if (outcomes.size !== 1) return null
  const outcome = [...outcomes][0]
  // "אתמול", "מאתמול", "של אתמול": yesterday.
  let yesterday = false
  ws = ws.filter((w) => {
    const y = /^(?:מ|ו|של)?אתמול$/.test(w)
    yesterday ||= y
    return !y && !DONE.test(w) && !POSTPONED.test(w) && !CANCELLED.test(w) && !PARTIAL.test(w) && !CLOSE.test(w) && w !== 'לא'
  })
  const f = find(ws.join(' '), d, L.aliases, now, L.protect, true)
  if (f.workerIds.length || f.unsure.length || f.staffing.length || (yesterday && f.date)) return null
  if (!f.rest.every((w) => JOB_OK.test(w) || FILLER.has(w) || /^(?:היא|הוא|בהצלחה)$/.test(w))) return null
  const date = yesterday ? plus(now, -1) : f.date
  if (!f.location && !date && !f.description) return null
  const today = plus(now, 0)
  const fits = (s: ShiftRecord) =>
    !s.closure && s.date <= today && (!date || s.date === date) && (!f.location || s.location === f.location) && (!f.shiftKindId || s.shiftDefinitionId === f.shiftKindId) && (!f.description || s.jobDescription.includes(f.description))
  const jobs = d.shifts.filter(fits)
  // "העבודה של מחר בוטלה" may mean deleting a future job: not a closing, left to the next reader.
  if (!jobs.length && outcome === 'cancelled') return null
  if (!jobs.length) return { kind: 'say', text: `לא מצאתי עבודה פתוחה ${[f.location ? `ב${f.location}` : '', date ? dayText(date, now) : ''].filter(Boolean).join(' ')} לסגור.` }
  if (jobs.length > 1) return null
  const s = jobs[0]
  const how = { done: 'כבוצעה', partial: 'כבוצעה חלקית, ומה שנשאר יחכה ברשימת לשיבוץ', postponed: 'כנדחתה, והיא תחזור לרשימת לשיבוץ', cancelled: 'כבוטלה' }[outcome]
  return propose(`את העבודה ב${whereOf(s)} ${dayText(s.date, now).replace(/^היום$/, 'של היום')} אסגור ${how}.`, { closeJobs: [{ shiftId: s.id, outcome, note: '', reasonIds: [] }] })
}

// ---- A worker into a job that exists ----

const PUT = /^(?:ו?תשבץ|שבץ|תשבצי|תכניס|הכנס|תוסיף|הוסף|תשים|שים|תצרף|צרף|לשבץ|להכניס|להוסיף)$/
// "לעבודה", "בעבודה": a job that exists ("העבודה" alone may be the subject of another request).
const INTO = /^ו?[לב]עבודה$/

export function assignToJob(text: string, d: AppData, L: Learned, now: Date): Local {
  const ws = words(text)
  if (ws.filter((w) => PUT.test(w)).length !== 1 || !ws.some((w) => INTO.test(w))) return null
  if (ws.some((w) => NOT_PLAIN.test(w) || w === 'לא')) return null
  const f = find(text, d, L.aliases, now, L.protect)
  if (f.staffing.length || f.vehicle) return null
  if (f.unsure.length === 1) return which(d, text, f.unsure[0])
  if (!f.workerIds.length || f.unsure.length) return null
  if (!f.rest.every((w) => PUT.test(w) || INTO.test(w) || JOB_OK.test(w) || JOB_OK.test(bare(w)) || FILLER.has(w))) return null
  if (!f.location && !f.date && !f.description) return null
  const today = plus(now, 0)
  const jobs = d.shifts.filter(
    (s) =>
      !s.closure &&
      s.date >= today &&
      (!f.date || s.date === f.date) &&
      (!f.location || s.location === f.location) &&
      (!f.shiftKindId || s.shiftDefinitionId === f.shiftKindId) &&
      (!f.description || s.jobDescription.includes(f.description)),
  )
  if (!jobs.length) return { kind: 'say', text: `לא מצאתי עבודה ${[f.location ? `ב${f.location}` : '', f.date ? dayText(f.date, now) : ''].filter(Boolean).join(' ')} ביומן.` }
  if (jobs.length > 1) return null
  const s = jobs[0]
  const fresh = f.workerIds.filter((id) => !s.crew.some((c) => c.workerId === id))
  const names = f.workerIds.map((id) => fullName(d, id))
  if (!fresh.length) return { kind: 'say', text: `${names.join(' ו')} כבר בעבודה ב${whereOf(s)}.` }
  const summary = `אשבץ את ${fresh.map((id) => fullName(d, id)).join(' ואת ')} בעבודה ב${whereOf(s)} ${dayText(s.date, now)}.`
  return propose(summary, { ...NO_EDITS, setCrews: [{ shiftId: s.id, crew: [...s.crew.map((c) => ({ workerId: c.workerId })), ...fresh.map((workerId) => ({ workerId }))] }] })
}

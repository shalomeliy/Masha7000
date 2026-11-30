import type { AppData, Proposal, Screen } from './assistant'
import { dailyReport, reportSpeech } from './dailyReport'
import { isYes, normalizeProposal } from './assistant'
import type { Edits } from './assistantEdits'
import { continueDates, freeDates } from './freeDates'
import { HINTS, type Hint } from './hint'
import { closeName, nameDistance, nameLimit } from './nameMatch'
import { isWaiting } from './shifts'
import { workerState } from './workerState'
import { solve, type SolverOption } from './solvers'
import type { AssistantExample, ExampleAction, Vehicle } from '../types/models'
import { answerCar, CAR_WORD, carText, pickCar, plateDigits, readCar, type CarRef } from './vehicleRef'
import { normalize, type Reader } from './voiceNormalize'
import { absence, assignToJob, closeJob } from './freeEdits'

// Voice commands the app does by itself, free and instant, without asking Claude (the user's request,
// 2026-11-07: spend the Anthropic credit only on what really needs it). Two kinds:
//  - a fixed core: open a screen, the assistant's buttons, "who works tomorrow";
//  - actions learned from Claude: every confirmed request keeps what was said and what was done
//    (AssistantExample.action). From these the app learns the action words ("תפתח עבודה", "חולה"),
//    words of the manager's own that its lists do not have ("מטפסים" = טפסן), and which details the
//    action needs. A new request said the same way, with other names, days and places, is then done here.
// Safety: a request is handled here only when every word of it is explained; anything else goes to
// Claude. Nothing is saved without the manager's yes, as with Claude. Spikes: docs/spikes/free-commands.md,
// docs/spikes/learn-actions.md. Hebrew only: in another language everything goes to Claude.

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const NUMBERS: Record<string, number> = {
  אחד: 1, אחת: 1, שניים: 2, שני: 2, שתיים: 2, שתי: 2, שלושה: 3, שלוש: 3, שלושת: 3, ארבעה: 4, ארבע: 4, חמישה: 5, חמש: 5, שישה: 6, שש: 6,
}
// Built in, from the first time (the user's request, 2026-11-07): any of these verbs with "עבודה", or
// "עבודה חדשה", opens a new job. Learned phrasings add to them.
const JOB_VERBS = new Set(
  ['תפתח', 'פתח', 'תפתחי', 'תפתחו', 'לפתוח', 'פתוח', 'נפתח', 'תייצר', 'תייצרי', 'תייצרו', 'תיצור', 'צור', 'ליצור', 'יצור', 'תכניס', 'הכנס', 'תכניסי', 'להכניס', 'הכניס', 'תוסיף', 'הוסף', 'תוסיפי', 'להוסיף', 'הוסיף', 'תרשום', 'רשום', 'תרשמי', 'לרשום', 'תקבע', 'קבע', 'תקבעי', 'לקבוע', 'קבוע', 'תשים', 'שים', 'תגדיר'],
)
const NEW_WORDS = new Set(['חדשה', 'חדש'])
// Words that never start a job's description: questions and other actions (they go to Claude).
export const NOT_DESCRIPTION = /^(?:מה|מי|כמה|איפה|מתי|למה|איך|איזה|איזו|אילו|האם|תעביר|העבר|תזיז|הזז|תסגור|סגור|תבטל|בטל|תמחק|מחק|תדחה|דחה|תשנה|שנה|תבדוק|בדוק|תזכור|לא|אל|חולה|כחולה)$/
// A description that starts with ב ("בדיקת מצלמות") is not a place.
export const WORK_START = /^(?:בדיק|בני|ביצוע|ביקור|בירור|בטיחות|בקר|ברז|בסיס|בידוד|ביוב|בור)/
// Places of two words: towns ("באר שבע", "קרית גת") and named sites ("קניון הדרים", "תחנת הכוח").
const TOWN_FIRST = /^(?:קניון|תחנת|מרכז|אזור|פארק|מתחם|בניין|נמל|כביש|מחלף|צומת|רחוב|שכונת|מפעל|חוות|קיבוץ|מושב|מושבת|באר|קרית|קריית|בית|מצפה|ראש|תל|כפר|נווה|גבעת|רמת|מעלה|אור|עין|מגדל|נוף|שדה|פתח|ראשון|נס|גן|יד|מבשרת|זכרון|אבן|קצרין|רמת)$/
// "העבודה" is a job that exists, "עבודות" more than one: not one new job.
export const OTHER_JOB = /^(?:ו?ה|של|ו?ב|ו?ל)עבוד(?:ה|ות)$|^ו?עבודות$/
// Small words that carry no meaning in a command.
export const FILLER = new Set(['לי', 'את', 'עם', 'של', 'גם', 'ו', 'אני', 'צריך', 'רוצה', 'בבקשה', 'יש', 'עוד', 'ועוד', 'כולל', 'אתר', 'ה', 'אחד', 'אחת', 'הוא', 'היא', 'תודה', 'טוב', 'אוקיי'])
// Words that are never a worker's name, even when one sounds close ("חולה" is not "חולדה").
const NOT_NAMES = ['מישהו', 'מישהי', 'כולם', 'אף', 'הבן', 'הבת', 'הילד', 'הילדה', 'אשתי', 'בעלי', 'אמא', 'אבא', 'הם', 'הן', 'אתה', 'את', 'שלי', 'שלו', 'שלה']
const COMMON = new Set([
  ...NOT_NAMES,
  ...['חולה', 'כחולה', 'חולים', 'חולות', 'מחלה', 'במחלה', 'עבודה', 'עבודות', 'עבודת', 'תפתח', 'פתח', 'תפתחי', 'תשבץ', 'שבץ', 'תסגור', 'תעביר', 'תבטל', 'תזיז', 'חדשה', 'חדש', ...JOB_VERBS],
  ...['לילה', 'יום', 'היום', 'מחר', 'מחרתיים', 'עד', 'בעוד', 'ימים', 'יומיים', 'שבוע', 'שבועיים', 'הקרוב', 'הבא', 'הבאה', 'חופש', 'חופשה', 'מילואים', 'אילוץ', 'לינה', 'בוקר', 'צהריים', 'ערב', 'משמרת'],
])
// Shift types of a team by hours that are also a time of day: with a prefix ("בערב") they are not the type.
const PART_NAMES = ['בוקר', 'צהריים', 'ערב']
// Words that mean "assign people to it too".
const ASSIGN = /^(?:ו?תשבץ|ו?שבץ|ו?תשבצי|מישהו|אנשים)$/

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const plus = (now: Date, n: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n))

export const words = (s: string) =>
  s
    .replace(/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/g, (_, a, b, c) => `${a}-${b}${c ? `-${c}` : ''}`) // "15.11" stays one word
    .replace(/(?<=[א-ת])׳(?=[א-ת])/g, "'") // "דאצ׳יה" as one word, like "דאצ'יה" (speech-to-text writes either)
    .replace(/[?!.,״"׳:;/]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
/** A word without one leading ב/ל/ה/ו: "באילת" -> "אילת". */
export const bare = (w: string) => w.replace(/^(?:ו?[בלה]|ו)(?=.{2,})/, '')
const FINAL: Record<string, string> = { כ: 'ך', מ: 'ם', נ: 'ן', פ: 'ף', צ: 'ץ' }
// חשמלאים -> חשמלאי, טפסנים -> טפסן
const singular = (w: string) =>
  w
    .replace(/(?:ים|ות)$/, '')
    .replace(/א$/, 'אי')
    .replace(/[כמנפצ]$/, (c) => FINAL[c])

// Words that name the same certification: one called by any of them is found by the others
// ("2 מטפסים" asks for the certification "טיפוס").
const SAME_CERT = [['מטפס', 'טפסן', 'טיפוס']]
// A place that asks for no certification, said as it was when "כללי" was a role: "2 כללי".
const ANY_WORKER = /^(?:כללי|כלליים)$/
/** True when the word is one word of a longer certification name: "מטפס" in "מנהל צוות מטפסים". */
const partOfLonger = (word: string, certId: string, d: AppData) => {
  const rw = words(d.certifications.find((c) => c.id === certId)?.name ?? '')
  return rw.length > 1 && rw.some((w) => singular(w) === word)
}

/** "היום", "מחר", "ביום שלישי 10.11": how a date is said back. */
export function dayText(date: string, now: Date): string {
  if (date === plus(now, 0)) return 'היום'
  if (date === plus(now, 1)) return 'מחר'
  const d = new Date(`${date}T12:00:00`)
  return `ביום ${DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`
}

export interface Found {
  date?: string
  shiftKindId?: string
  location?: string
  // `certId`: the certification the places ask for ("רתך", "2 טכנאי מצלמות"); none = any worker ("2 כללי").
  staffing: { count: number; certId?: string }[]
  workerIds: string[]
  // A name said that is about equally close to more than one worker: the app asks which one.
  unsure: { at: number; n: number; ids: string[] }[]
  description?: string
  vehicle?: CarRef // "רכב 678", "רכב 345 דאצ'יה" (src/lib/vehicleRef.ts)
  rest: string[] // words not explained: action words, or things unknown
  restAt: number[] // their places in the sentence
}

/** Everything in the sentence that the app's own lists explain. */
export function find(said: string, d: AppData, aliases: Record<string, string>, now: Date, protect: Set<string> = new Set(), noCars = false): Found {
  const ws = words(said)
  const used = new Array<boolean>(ws.length).fill(false)
  const out: Found = { staffing: [], workerIds: [], unsure: [], rest: [], restAt: [] }
  const take = (i: number, n = 1) => {
    for (let k = i; k < i + n; k++) used[k] = true
  }
  const isDayWord = (w: string) => /^(?:ב|ל)?יום$/.test(w)
  // A vehicle first: its make or model is never read as a worker, a place or a certification.
  const stop = (w: string) => FILLER.has(w) || COMMON.has(w) || JOB_VERBS.has(w) || protect.has(w) || DAYS.includes(w) || /^ו?[בל]?(?:עבודה|עבודת)$/.test(w)
  // `noCars`: layer 1 reads bits of a sentence many times, and matching makes by sound is slow.
  out.vehicle = noCars ? undefined : readCar(ws, used, d.vehicles ?? [], stop)

  // Places: all the words of a known place, in a row (the first maybe with ב/ל).
  // Places: the list, and every place a job was already at (said once, known from then on).
  const used0 = [...d.shifts, ...d.pendingJobs].map((s) => s.location?.trim()).filter((x): x is string => Boolean(x))
  const knownPlaces = [...d.places.map((p) => p.name), ...new Set(used0)].filter((n, i, all) => all.indexOf(n) === i).map((name) => ({ name }))
  for (const p of knownPlaces) {
    const pw = words(p.name)
    for (let i = 0; i + pw.length <= ws.length; i++) {
      if (pw.every((w, k) => !used[i + k] && (k === 0 ? bare(ws[i]) === w || ws[i] === w : ws[i + k] === w))) {
        if (!out.location || p.name.length > out.location.length) out.location = p.name
        take(i, pw.length)
      }
    }
  }
  // A place said by its first word only ("בערד" for "ערד 17"), when exactly one place starts with it.
  if (!out.location) {
    for (let i = 0; i < ws.length; i++) {
      if (used[i]) continue
      const hits = used[i] ? [] : knownPlaces.filter((p) => {
        const first = words(p.name)[0]
        return words(p.name).length > 1 && /^(?:ו?[בל])/.test(ws[i]) && bare(ws[i]) === first
      })
      if (hits.length === 1) {
        out.location = hits[0].name
        take(i)
        break
      }
    }
  }
  // Workers said exactly by first name (maybe with the last name); the rest of the names come last, by closeness.
  const workerAt = (i: number, exact: boolean) => {
    if (used[i]) return
    const said1 = ws[i]
    if (!exact && (FILLER.has(said1) || COMMON.has(said1) || COMMON.has(bare(said1)) || protect.has(bare(said1)))) return
    const near = (heard: string, name: string) => Math.min(nameDistance(heard, name), nameDistance(bare(heard), name))
    const next = ws[i + 1] && !used[i + 1] ? ws[i + 1] : ''
    const scored = d.workers
      .filter((x) => x.status !== 'inactive')
      .map((x) => {
        const first = exact ? (bare(said1) === x.firstName || said1 === x.firstName ? 0 : Infinity) : near(said1, x.firstName)
        const last = next && x.lastName ? nameDistance(next, x.lastName) : Infinity
        return { x, first, last: last <= nameLimit(x.lastName) ? last : Infinity }
      })
      .filter((c) => c.first <= nameLimit(c.x.firstName))
    if (!scored.length) return
    // The last name said too decides between workers of one first name.
    const withLast = scored.filter((c) => c.last < Infinity)
    const pool = withLast.length ? withLast : scored
    const total = (c: (typeof pool)[number]) => c.first + (withLast.length ? c.last : 0)
    const best = Math.min(...pool.map(total))
    // Equally close (an exact name beats any near one): ask which.
    const tied = pool.filter((c) => (best === 0 ? total(c) === 0 : total(c) <= best + 0.5))
    const n = withLast.length ? 2 : 1
    if (tied.length === 1) out.workerIds.push(tied[0].x.id)
    else out.unsure.push({ at: i, n, ids: tied.map((c) => c.x.id) })
    take(i, n)
  }
  for (let i = 0; i < ws.length; i++) workerAt(i, true)
  // Kinds of job: "לינה", "כולל לינה", "עבודת לילה", "יום" (not the "יום" of "יום שלישי").
  for (let i = 0; i < ws.length; i++) {
    if (used[i]) continue
    if (/^ו?היום$/.test(ws[i])) continue // "היום" is today, not the kind "יום"
    // Shifts by hours: "משמרת ערב" / "ערב" names the type; "בערב" / "בבוקר" stays a time of day (a constraint).
    const shiftWord = i > 0 && /^(?:ה|ב|ל)?משמרת$/.test(ws[i - 1])
    const def = d.shiftDefinitions.find((s) => s.name === ws[i] || (s.name === bare(ws[i]) && (shiftWord || !PART_NAMES.includes(s.name))))
    if (!def || DAYS.includes(bare(ws[i + 1] ?? ''))) continue
    out.shiftKindId = def.id
    take(i)
    if (i > 0 && (/^(?:עבודת|כולל|עם)$/.test(ws[i - 1]) || shiftWord)) take(i - 1)
  }
  // Dates.
  for (let i = 0; i < ws.length; i++) {
    if (used[i]) continue
    const w = ws[i]
    if (/^ו?(?:ה)?היום$/.test(w) || w === 'היום') (out.date = plus(now, 0)), take(i)
    else if (/^(?:ו|עד )?מחר$/.test(w)) (out.date = plus(now, 1)), take(i)
    else if (w === 'מחרתיים') (out.date = plus(now, 2)), take(i)
    else {
      const day = DAYS.indexOf(bare(w))
      const prev = ws[i - 1] ?? ''
      const next = ws[i + 1] ?? ''
      // "שני" in "שני מטפסים" is a count: a day comes after "יום", has ב/ל, or "הקרוב/הבא" after it.
      if (day < 0 || !(isDayWord(prev) || /^[בל]/.test(w) || /^(?:הקרוב|הבא)$/.test(next))) continue
      out.date = plus(now, (day - now.getDay() + 7) % 7 || 7)
      take(i)
      if (isDayWord(prev)) take(i - 1)
      if (/^(?:הקרוב|הבא)$/.test(next)) take(i + 1)
    }
  }
  // "15.11", "ב-15.11.26", "עד 20.11": a day and month, the next one from today when no year is said.
  for (let i = 0; i < ws.length; i++) {
    if (used[i]) continue
    const m = /^(?:ו?[בל]-?|עד-?)?(\d{1,2})-(\d{1,2})(?:-(\d{2,4}))?$/.exec(ws[i])
    if (!m) continue
    const [day, month] = [Number(m[1]), Number(m[2])]
    let year = m[3] ? Number(m[3]) + (m[3].length === 2 ? 2000 : 0) : now.getFullYear()
    const at = (y: number) => new Date(y, month - 1, day)
    if (!m[3] && iso(at(year)) < plus(now, 0)) year++
    const date = at(year)
    if (date.getMonth() !== month - 1 || date.getDate() !== day) continue // not a real date
    out.date = iso(date)
    take(i)
  }
  // "בעוד יומיים", "עוד שבוע", "בעוד 3 ימים".
  for (let i = 0; i < ws.length; i++) {
    if (used[i] || !/^(?:ב)?עוד$/.test(ws[i])) continue
    const SPANS: Record<string, number> = { יומיים: 2, שבוע: 7, שבועיים: 14 }
    const n = NUMBERS[ws[i + 1] ?? ''] ?? (/^\d{1,2}$/.test(ws[i + 1] ?? '') ? Number(ws[i + 1]) : 0)
    if (SPANS[ws[i + 1] ?? '']) (out.date = plus(now, SPANS[ws[i + 1]])), take(i, 2)
    else if (n && /^(?:ימים|יום)$/.test(ws[i + 2] ?? '')) (out.date = plus(now, n)), take(i, 3)
  }
  // "עד" before a date: part of it.
  for (let i = 0; i < ws.length; i++) if (!used[i] && ws[i] === 'עד' && used[i + 1]) take(i)
  // Certifications with a count: "שני מטפסים", "טכנאי מצלמות אחד", "חשמלאי".
  // The longest names first: "מנהל צוות מטפסים" is read whole before any shorter one in it.
  // Said alone or in the plural ("רתך", "רתכים", "שני טכנאי מצלמות"): the list's own names are
  // matched word by word, singular or plural.
  const names = d.certifications.map((c) => ({ id: c.id, name: c.name })).sort((a, b) => words(b.name).length - words(a.name).length)
  // [certification id, or '' for a place anyone fills; how many words it took]
  const certAt = (i: number): [string, number] | null => {
    for (const r of names) {
      const rw = words(r.name)
      if (rw.length && rw.every((w, k) => !used[i + k] && (singular(bare(ws[i + k] ?? '')) === singular(w) || bare(ws[i + k] ?? '') === w))) return [r.id, rw.length]
    }
    const one = singular(bare(ws[i] ?? ''))
    // "2 כללי": places with no certification, only after a number.
    const before = (ws[i - 1] ?? '').replace(/^ו(?=.)/, '')
    if (ANY_WORKER.test(bare(ws[i] ?? '')) && (NUMBERS[before] || /^\d{1,2}$/.test(before))) return ['', 1]
    // "מטפסים" when the certification is called "טיפוס" or "טפסן".
    const same = SAME_CERT.find((g) => g.includes(one))
    const synonym = same && d.certifications.find((c) => words(c.name).length === 1 && same.includes(singular(c.name)))
    if (synonym) return [synonym.id, 1]
    // A learned word never stands for a longer name it is only part of ("מטפסים" is not "מנהל צוות מטפסים").
    const alias = aliases[one]
    return alias && d.certifications.some((c) => c.id === alias) && !partOfLonger(one, alias, d) ? [alias, 1] : null
  }
  const addCert = (i: number, r: [string, number]) => {
    let count = 1
    const before = (ws[i - 1] ?? '').replace(/^ו(?=.)/, '') // "ושני מטפסים"
    const after = ws[i + r[1]] ?? ''
    if (i > 0 && !used[i - 1] && (NUMBERS[before] || /^\d{1,2}$/.test(before))) (count = NUMBERS[before] ?? Number(before)), take(i - 1)
    else if (NUMBERS[after] && !used[i + r[1]]) (count = NUMBERS[after]), take(i + r[1])
    out.staffing.push(r[0] ? { count, certId: r[0] } : { count })
    take(i, r[1])
  }
  for (let i = 0; i < ws.length; i++) {
    if (used[i]) continue
    const r = certAt(i)
    if (r) addCert(i, r)
  }
  // A known job type as the description.
  for (const j of d.jobTypes) {
    const jw = words(j.name)
    for (let i = 0; i + jw.length <= ws.length; i++) {
      if (jw.every((w, k) => !used[i + k] && ws[i + k] === w)) (out.description = j.name), take(i, jw.length)
    }
  }
  // Names not said exactly: the closest worker, when one is close enough (typos, speech recognition, English).
  for (let i = 0; i < ws.length; i++) workerAt(i, false)
  // A one-word certification heard a little wrong ("רתח" for "רתך"): only sound-alike letters differ.
  for (let i = 0; i < ws.length; i++) {
    const w = bare(ws[i])
    if (used[i] || w.length < 3 || FILLER.has(ws[i]) || COMMON.has(ws[i]) || COMMON.has(w) || protect.has(w) || JOB_VERBS.has(ws[i]) || /\d/.test(w)) continue
    const hits = names.filter((r) => words(r.name).length === 1 && nameDistance(singular(w), singular(r.name)) <= 0.5)
    if (hits.length === 1) addCert(i, [hits[0].id, 1])
  }
  ws.forEach((w, i) => {
    if (!used[i] && !FILLER.has(w)) {
      out.rest.push(w)
      out.restAt.push(i)
    }
  })
  return out
}

// ---- What was learned from Claude's confirmed actions ----

export interface Learned {
  job: { words: string[][] } // action words of each learned example (the built-in verbs come on top: JOB_VERBS)
  sick: { words: string[][]; needsDate: boolean }
  aliases: Record<string, string> // a word of the manager's -> certification id
  protect: Set<string> // learned action words: never read as a worker's name
  // Words the manager said around confirmed requests of more than one kind ("תקשיב" before a job and
  // before a sickness): they carry no action, so layer 1 drops them anywhere (templates layer 3).
  filler?: Set<string>
}

type JobField = 'date' | 'shiftKindId' | 'location' | 'jobDescription' | 'staffing'

/** What a confirmed proposal teaches, if it is an action the app can learn (one new job, or one worker sick). */
export function exampleAction(p: Proposal, asked: string[]): ExampleAction | undefined {
  if (!asked.length) return undefined
  // Notes and lessons may come with any action; they do not change what the action is.
  const others = p.assignShiftIds.length + p.workers.length + p.closeJobs.length + p.deleteJobIds.length
  // A new place or job type may be added to the lists together with the job.
  if (p.jobs.length === 1 && !others && !p.editJobs.length && !p.addConstraints.length && !p.editWorkers.length && !p.setCrews.length && !p.jobs[0].crew.length) {
    const j = p.jobs[0]
    return {
      type: 'job',
      said: asked.join(' / ').slice(0, 400),
      job: { date: j.date, shiftKindId: j.shiftKindId, location: j.location, jobDescription: j.jobDescription, staffing: j.staffing.map((s) => ({ count: s.count, ...(s.certificationIds[0] ? { certId: s.certificationIds[0] } : {}) })), autoAssign: j.autoAssign },
    }
  }
  const sick = p.editWorkers.filter((w) => w.status === 'sick')
  // A replacement picked for him (crews, a moved job) and an absence of the same worker may come with it.
  const otherWorker = p.addConstraints.some((c) => c.workerId !== sick[0]?.workerId)
  if (sick.length === 1 && p.editWorkers.length === 1 && !p.jobs.length && !others && !p.listItems.length && !otherWorker) {
    // Only the first sentence: the rest is the choice of a replacement.
    return { type: 'sick', said: asked[0].slice(0, 200), workerId: sick[0].workerId, until: sick[0].sickUntil }
  }
  // A sickness ahead ("חולה מחר") is saved as an absence on that day.
  const absence = p.addConstraints
  if (!sick.length && absence.length === 1 && /מחל|חול/.test(absence[0].note) && !p.editWorkers.length && !p.jobs.length && !others && !p.listItems.length) {
    return { type: 'sick', said: asked[0].slice(0, 200), workerId: absence[0].workerId, until: absence[0].to || absence[0].from }
  }
  return undefined
}

export function learn(examples: AssistantExample[], d: AppData): Learned {
  const L: Learned = { job: { words: [] }, sick: { words: [], needsDate: false }, aliases: {}, protect: new Set(), filler: new Set() }
  for (const ex of examples) {
    const a = ex.action
    if (!a) continue
    const then = new Date(ex.createdAt)
    // Learn from the sentence as layer 1 reads it: no filler, labels, time or corrected values in the template.
    const n = normalize(a.said, reader(d, L, then))
    const text = 'claude' in n ? a.said : n.text
    if (a.type === 'job') {
      let f = find(text, d, L.aliases, then)
      // A certification Claude understood by a word the list does not hold: the word after its count is its name.
      // Examples saved while roles existed have no `certId` and teach nothing here.
      const ws = words(text)
      for (const s of a.job.staffing) {
        if (!s.certId || f.staffing.some((x) => x.certId === s.certId)) continue
        const i = ws.findIndex((w, k) => NUMBERS[ws[k - 1] ?? ''] === s.count && f.rest.includes(w))
        if (i >= 0 && !partOfLonger(singular(bare(ws[i])), s.certId, d)) L.aliases[singular(bare(ws[i]))] = s.certId
      }
      f = find(text, d, L.aliases, then)
      // The action's own values are slots, never part of the template, also when the lists did not explain them.
      const slots = slotWords([a.job.jobDescription, a.job.location])
      L.job.words.push(f.rest.map(bare).filter((w, k) => !slots.has(w) && !slots.has(f.rest[k]) && !isValue(w) && !ASSIGN.test(w)))
    } else {
      const f = find(text, d, L.aliases, then)
      const w = d.workers.find((x) => x.id === a.workerId)
      // The worker's name is a slot: it is the name said, however it was spelled.
      const name = f.rest.filter((x) => w && (closeName(x, w.firstName) || closeName(bare(x), w.firstName) || closeName(x, w.lastName)))
      if (!f.workerIds.includes(a.workerId) && !name.length) continue // the sentence does not name him
      L.sick.words.push(f.rest.filter((x) => !name.includes(x)).map(bare).filter((x) => !isValue(x)))
    }
  }
  for (const ws of [...L.job.words, ...L.sick.words]) for (const w of ws) L.protect.add(w)
  // Learned from repeats: a word left around confirmed requests of both kinds is filler, not an action.
  const jobWords = new Set(L.job.words.flat())
  for (const w of new Set(L.sick.words.flat())) if (jobWords.has(w) && fillerOk(w)) L.filler!.add(w)
  // Built in, from the first time (the user's request): "<worker> חולה <when>". Learned phrasings add to it.
  L.sick.words.push(['חולה'])
  // Speech recognition often hears "X חולה" as "X כחולה" ("blue"; the log, 2026-11-23, 3 times).
  L.sick.words.push(['כחולה'])
  L.sick.needsDate = false
  return L
}

/** The words of a value (a place, a description): each also without its ב/ל/ה. */
const slotWords = (values: string[]) => new Set(values.flatMap((v) => words(v ?? '')).flatMap((w) => [w, bare(w)]))
/** A number or a date written in digits: always a value. */
const isValue = (w: string) => /\d/.test(w)

/** True when all the action words of one learned example were said. */
const said = (examples: string[][], rest: string[]) => examples.some((ws) => ws.length > 0 && ws.every((w) => rest.includes(w)))

// ---- Handling a sentence ----

export interface PendingJob {
  job: { date: string; shiftKindId: string; location: string; jobDescription: string; staffing: { count: number; certificationIds?: string[] }[]; autoAssign: boolean; vehicleId?: string; startTime?: string; crew?: string[] }
  missing: JobField[]
  note?: string // said first in the read-back: a vehicle whose make or model was said wrong
  kindOpen?: boolean // the manager said he does not know the kind yet: it is not asked again
  pinned?: string[] // "מתי יוסי וניר פנויים" (src/lib/freeDates.ts): the answer leads to the days they are free
}

export type Local =
  | { kind: 'open'; screen: Screen; hint?: Hint; text: string }
  | { kind: 'say'; text: string }
  | { kind: 'propose'; proposal: Proposal }
  | { kind: 'advise'; spoken: string; options: SolverOption[]; extra: Edits; extraText: string }
  | { kind: 'ask'; question: string; pending: PendingJob }
  | { kind: 'which'; question: string; pending: PendingWho }
  | { kind: 'whichCar'; question: string; pending: PendingCar }
  | null

/** Vehicles that fit what was said about equally ("רכב 345" and two plates end with it): which one. */
export interface PendingCar {
  text: string // the sentence as said
  at: number // where the vehicle is in it (words)
  n: number // how many words it took
  ids: string[] // the vehicles it may be
  base?: Proposal // a correction of this proposal ("לא, רכב 345"), not a new request
}

/** A name said that is about equally close to more than one worker, waiting for the manager to say which. */
export interface PendingWho {
  text: string // the sentence as said
  at: number // where the name is in it (words)
  n: number // how many words the name took
  ids: string[] // the workers it may be
}

const SCREENS: [RegExp, Screen][] = [
  [/^(?:ה)?(?:יומן|לוח|לוח העבודות|לוח זמנים)$/, 'calendar'],
  [/^(?:ה)?(?:שיבוץ|לשיבוץ|עבודות לשיבוץ|עבודות שמחכות|רשימת ההמתנה)$/, 'toSchedule'],
  [/^(?:ה)?(?:עובדים|רשימת העובדים|רשימת עובדים|צוות)$/, 'workers'],
  [/^(?:ה)?(?:ארכיון|היסטוריה|דוחות)$/, 'archive'],
  [/^(?:ה)?(?:הגדרות)$/, 'settings'],
  [/^(?:ה)?(?:יומן אישי|יומן שלי|יומן האישי|יומן האישי שלי)$/, 'journal'],
  [/^(?:ה)?(?:רכבים|רשימת הרכבים|רשימת רכבים|צי הרכב)$/, 'vehicles'],
]
const SCREEN_NAME: Record<Screen, string> = { calendar: 'היומן', toSchedule: 'העבודות שמחכות ביומן', workers: 'העובדים', archive: 'הארכיון', settings: 'ההגדרות', journal: 'היומן האישי', vehicles: 'הרכבים' }

const BUTTONS: [RegExp, Hint, string][] = [
  [/^(?:תשלח|תשתף|שלח|שתף|תפיץ)(?: לי)?(?: לצוות| לעובדים)? (?:את )?(?:ה)?(?:שבוע|סידור|סידור השבועי|סידור של השבוע|לוח של השבוע)(?: בווטסאפ| לצוות| לעובדים| לקבוצה)?$/, 'shareWeek', 'הנה הכפתור לשליחת הסידור.'],
  [/^(?:(?:תפתח|פתח|יש לי|צריך|תוסיף)(?: לי)? )?(?:עבודה )?(?:דחופה|קריאה דחופה|עבודה דחופה)$/, 'urgentNow', 'הנה הכפתור לעבודה דחופה.'],
  [/^(?:(?:תבקש|בקש|תשלח|שלח)(?: מה(?:עובדים|צוות))? (?:את )?(?:ה)?אילוצים(?: מה(?:עובדים|צוות))?)$/, 'requestConstraints', 'הנה הכפתור לבקשת אילוצים.'],
  [/^(?:תשלח|שלח|תן לי|תביא לי|תיצור|צור)(?: לי)? (?:את )?(?:ה)?(?:קישור|לינק) (?:ה)?(?:הצטרפות|להצטרפות|לעובד חדש)$/, 'joinLink', 'הנה הקישור להצטרפות.'],
]

function clean(s: string): string {
  return s
    .replace(/[?!.,״"׳']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:היי|הי|שלום|טוב|אוקיי|אוקי|יאללה)\s+/, '')
    .replace(/\s+(?:בבקשה|תודה|רגע|עכשיו)$/, '')
    .replace(/^(?:בבקשה|אפשר|תוכלי|תוכל)\s+/, '')
}

/** The fixed core: screens, the assistant's buttons, who works on a day. */
function fixed(text: string, d: AppData, now: Date): Local {
  const s = clean(text)
  if (!s || s.split(' ').length > 9) return null
  const open = /^(?:(?:תפתח|פתח|תפתחי|תראה|הראה|תציג|לך|תעבור|עבור|תעביר|קח)(?: לי(?= |$)| אותי)?(?: את| ל| אל| למסך| למסך של)? ?)?(.+)$/.exec(s)
  if (open) {
    const target = open[1].replace(/^(?:מסך |מסך ה|את )/, '').replace(/^ל(?=יומן|עובדים|הגדרות|ארכיון)/, '')
    for (const [re, screen] of SCREENS) if (re.test(target)) return { kind: 'open', screen, text: `פותח את ${SCREEN_NAME[screen]}.` }
  }
  for (const [re, hint, text] of BUTTONS) if (re.test(s)) return { kind: 'open', screen: HINTS[hint], hint, text }
  const who = /^(?:מי (?:עובד|עובדים|יוצא|יוצאים|בעבודה|משובץ|משובצים)|מה יש(?: לנו)?|איזה עבודות יש|אילו עבודות יש|מה העבודות|מה הסידור|מה מתוכנן|יש עבודות) (.+)$/.exec(s)
  if (who) {
    const f = find(who[1], d, {}, now)
    if (f.date && !f.rest.length && !f.location && !f.workerIds.length && !f.unsure.length && !f.staffing.length && !f.vehicle) return { kind: 'say', text: whoWorks(f.date, d, now) }
  }
  // "מי חולה היום/מחר" (the log, 2026-11-16, twice): answered from the workers' cards. No day = today.
  const sick = /^מי (?:חולה|חולים|במחלה|בחופשת מחלה)(?: (.+))?$/.exec(s)
  if (sick) {
    if (!sick[1]) return { kind: 'say', text: whoSick(plus(now, 0), d, now) }
    const f = find(sick[1], d, {}, now)
    if (f.date && f.date >= plus(now, 0) && !f.rest.length && !f.location && !f.workerIds.length && !f.unsure.length && !f.staffing.length && !f.vehicle)
      return { kind: 'say', text: whoSick(f.date, d, now) }
  }
  // "מה בדוח היומי", "מה חסר למחר" (the owner, 2026-11-28): the daily report, said from the data, free.
  if (DAILY_REPORT.test(s)) return { kind: 'say', text: reportSpeech(dailyReport({ workers: d.workers, records: d.shifts, defs: d.shiftDefinitions, certifications: d.certifications }, plus(now, 0))) }
  return null
}

const DAILY_REPORT = /^(?:(?:תקריא|תקריאי|הקרא|תגיד|תגידי|ספר|תספר|מה|מה יש|מה כתוב|תראה|הראה)(?: לי)? )?(?:את |ב|על )?(?:ה)?דוח (?:ה)?יומי$|^(?:מה|איזה דברים|מה עוד) (?:חסר|חסרים|לא מסודר|פתוח|פתוחים)(?: לי)?(?: (?:למחר|מחר|למחרתיים))?$|^(?:יש|האם יש) (?:בעיות|בעיה|חוסרים)(?: (?:למחר|מחר|בעבודות של מחר))?$/

/** "Who is sick" on a day (today or later), from each worker's status and dated sick days, said back. */
export function whoSick(date: string, d: AppData, now: Date): string {
  const when = dayText(date, now)
  const sick = d.workers.filter((w) => w.status !== 'inactive' && workerState(w, date).id === 'sick')
  if (!sick.length) return `${when} אין חולים.`
  const names = sick.map((w) => `${w.firstName} ${w.lastName}`.trim())
  return sick.length === 1 ? `${when} חולה אחד: ${names[0]}.` : `${when} ${sick.length} חולים: ${names.join(', ')}.`
}

/** "Who works" from the data, said back. */
export function whoWorks(date: string, d: AppData, now: Date): string {
  const day = d.shifts.filter((s) => s.date === date)
  const when = dayText(date, now)
  if (!day.length) return `${when} אין עבודות.`
  const name = (id: string) => {
    const w = d.workers.find((x) => x.id === id)
    return w ? `${w.firstName} ${w.lastName}`.trim() : 'עובד שנמחק'
  }
  const parts = day.map((s) => {
    const kind = d.shiftDefinitions.find((k) => k.id === s.shiftDefinitionId)?.name
    const crew = s.crew.length ? s.crew.map((c) => name(c.workerId)).join(', ') : 'עוד אין צוות'
    return `${kind ? `${kind} ` : ''}ב${s.location}: ${crew}`
  })
  return `${when} ${day.length === 1 ? 'יש עבודה אחת' : `יש ${day.length} עבודות`}. ${parts.join('. ')}.`
}

export const QUESTIONS: Record<JobField, (d: AppData) => string> = {
  date: () => 'באיזה יום?',
  shiftKindId: (d) => `איזו עבודה, ${d.shiftDefinitions.map((s) => s.name).join(', ')}?`,
  location: () => 'איפה?',
  jobDescription: () => 'מה עושים שם?',
  staffing: () => 'כמה אנשים צריך, ועם איזו הסמכה?',
}

/** " רכב 678, סיטרואן ברלינגו.": the vehicle as every read-back says it (the user's rule, 2026-11-15). */
const carLine = (d: AppData, id: string | undefined) => {
  const v = id ? (d.vehicles ?? []).find((x) => x.id === id) : undefined
  return v ? ` רכב ${carText(v)}.` : ''
}

function jobProposal(job: PendingJob['job'], d: AppData, now: Date, note = ''): Proposal {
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

/**
 * What a new job cannot be saved without. Everything else may be left out (the user's request,
 * 2026-11-07): with no date it goes to the לשיבוץ list, with a date to the calendar.
 */
export const missingOf = (job: PendingJob['job'], kindOpen = false): JobField[] => [
  // A job with no date may wait in לשיבוץ without a kind when the manager does not know it yet.
  ...(job.shiftKindId || (kindOpen && !job.date) ? [] : (['shiftKindId'] as const)),
  ...(job.location || job.jobDescription ? [] : (['location'] as const)),
  ...((job.autoAssign || job.crew?.length) && !job.date ? (['date'] as const) : []), // people are assigned only to a dated job
]

/** "תכניס לי עבודה", "עבודה חדשה", or the action words of a learned example. */
function jobSaid(f: Found, text: string, L: Learned): boolean {
  if (words(text).some((w) => OTHER_JOB.test(w))) return false
  const rest = f.rest.map(bare)
  if (said(L.job.words, rest.filter((w) => !ASSIGN.test(w)))) return true
  // "משמרת" opens one too (a team with shifts by hours: "תפתח משמרת ערב מחר").
  return words(text).some((w) => /^ו?(?:עבוד[הת]|משמרת)$/.test(w)) && f.rest.some((w, k) => JOB_VERBS.has(w) || JOB_VERBS.has(rest[k]) || NEW_WORDS.has(w))
}
/** A word that belongs to "open a job" itself, not to its details. */
const isJobWord = (w: string, b: string, L: Learned) =>
  JOB_VERBS.has(w) || JOB_VERBS.has(b) || NEW_WORDS.has(b) || b === 'עבודה' || b === 'משמרת' || ASSIGN.test(b) || L.job.words.some((x) => x.includes(b))

/** A new job said the way a learned one was. */
function learnedJob(text: string, d: AppData, L: Learned, now: Date, startTime = ''): Local {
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

/** The answer to "למי התכוונת": the sentence again with the worker picked, or null when the answer is not one of them. */
export function continueWho(text: string, p: PendingWho, d: AppData, L: Learned, now: Date): { text: string; local: Local } | null {
  const ws = words(text)
  const options = p.ids.map((id) => d.workers.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x))
  // "כן" does not say which, unless only one was offered ("אולי התכוונת לדני לוי?").
  let pick = isYes(clean(text)) ? (options.length === 1 ? 0 : null) : pickedOption(text, options.length)
  if (pick === null) {
    // A first name, a last name or both: the one option it fits, and only that one.
    const fits = options.map((w) => {
      const full = words(`${w.firstName} ${w.lastName}`)
      const meant = ws.filter((x) => !FILLER.has(x) && !/^(?:ל|את|כן|ה)$/.test(x))
      return meant.length > 0 && meant.every((x) => full.some((n) => closeName(x, n) || closeName(bare(x), n)))
    })
    const only = fits.filter(Boolean).length === 1 ? fits.indexOf(true) : -1
    // When the said words fit both, the closer last name decides.
    if (only < 0) {
      const scores = options.map((w) => Math.min(...ws.map((x) => nameDistance(x, w.lastName || '\u0000'))))
      const best = Math.min(...scores)
      if (fits.every(Boolean) && scores.filter((x) => x === best).length === 1 && best <= 1) pick = scores.indexOf(best)
    } else pick = only
  }
  if (pick === null || pick < 0) return null
  const w = options[pick]
  const said1 = words(p.text)
  const fixed1 = [...said1.slice(0, p.at), w.firstName, ...(w.lastName ? [w.lastName] : []), ...said1.slice(p.at + p.n)].join(' ')
  // With the full name the sentence is about him alone (all workers stay in, as replacements).
  const local = handleFree(fixed1, d, L, now)
  return local ? { text: fixed1, local } : null
}

function learnedSick(text: string, d: AppData, L: Learned, now: Date): Local {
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

/** Which of the offered solutions was picked by voice: "כן", "לעשות את זה", "הראשון", "פתרון 2", "את השלישי". Null if none. */
export function pickedOption(text: string, count: number): number | null {
  const t = clean(text).replace(/^(?:כן|טוב|אוקיי|יאללה)\s+/, '').replace(/^(?:את|תעשה את|לעשות את|תבחר את|בוא נעשה את)\s+/, '')
  if (isYes(t) || /^(?:(?:ת|ל)עשות?|תעשה|תבצע|לבצע)(?: את)? (?:זה|הפתרון הזה|ההמלצה)$/.test(t) || t === 'זה') return 0
  const ORD: [RegExp, number][] = [
    [/^(?:(?:ה)?פתרון |(?:ה)?אפשרות )?(?:ה)?(?:ראשון|ראשונה|1|אחד|אחת)$/, 0],
    [/^(?:(?:ה)?פתרון |(?:ה)?אפשרות )?(?:ה)?(?:שני|שנייה|שניה|2|שתיים)$/, 1],
    [/^(?:(?:ה)?פתרון |(?:ה)?אפשרות )?(?:ה)?(?:שלישי|שלישית|3|שלוש)$/, 2],
  ]
  for (const [re, i] of ORD) if (re.test(t) && i < count) return i
  return null
}

// ---- A new worker: "תוסיף עובד חדש משה כהן 050-1234567 חשמלאי" (built in, the user's request, 2026-11-07) ----

const WORKER_VERBS = new Set(['תוסיף', 'הוסף', 'תוסיפי', 'להוסיף', 'תכניס', 'הכנס', 'תכניסי', 'להכניס', 'תרשום', 'רשום', 'תרשמי', 'לרשום', 'תפתח', 'פתח', 'תייצר', 'תיצור', 'צור', 'תקלוט', 'קלוט', 'לקלוט', 'תשים', 'שים'])
// Words around the name and phone that say nothing more.
const WORKER_WORDS = /^(?:ו?עובד|ו?עובדת|חדש|חדשה|בשם|שם|שמו|שמה|קוראים|לו|לה|שלו|שלה|טלפון|הטלפון|נייד|הנייד|פלאפון|מספר|המספר|מספרו|עם|תפקיד|בתפקיד|הסמכה|הסמכות|ההסמכה|בהסמכה|והסמכה|והתפקיד|והוא|והיא|הוא|היא|זה|לרשימה|לרשימת|העובדים|לעובדים|לצוות)$/
const PHONE = /(?:\+972|0)(?:[\s-]?\d){8,9}(?!\d)/g

/** The new worker the sentence asks for, or null when it is anything more than that. */
function newWorkerPlan(text: string, d: AppData, now: Date): { firstName: string; lastName: string; mobilePhone: string; certificationIds: string[] } | null {
  const phones = text.match(PHONE) ?? []
  if (phones.length > 1) return null // two workers, or two numbers: Claude
  const rest = text.replace(PHONE, ' ')
  const ws = words(rest)
  if (!ws.some((w) => WORKER_VERBS.has(w)) || !ws.some((w) => /^ו?עובד(?:ת)?$/.test(w))) return null
  if (ws.some((w) => /^(?:ו?ה?עובדים|ו?ה?עובדות|העובד|העובדת|לעובד|לעובדת)$/.test(w))) return null // several, or one that exists
  // Certifications only: no worker names, places or job types are read here (the name is new).
  const f = find(rest, { ...d, workers: [], places: [], jobTypes: [] }, {}, now)
  if (f.date || f.shiftKindId || f.description || f.vehicle || f.staffing.some((s) => s.count !== 1)) return null
  const at = f.restAt.filter((_, k) => !WORKER_VERBS.has(f.rest[k]) && !WORKER_WORDS.test(f.rest[k]) && !COMMON.has(f.rest[k]))
  // The name: one to three words in a row, nothing else unexplained.
  if (!at.length || at.length > 3 || at.some((x, k) => k > 0 && x !== at[k - 1] + 1)) return null
  const name = at.map((x) => ws[x])
  if (name.some((w) => isValue(w) || NOT_DESCRIPTION.test(w) || w.length < 2)) return null
  return { firstName: name[0], lastName: name.slice(1).join(' '), mobilePhone: (phones[0] ?? '').replace(/[^\d+]/g, ''), certificationIds: [...new Set(f.staffing.flatMap((s) => s.certId ?? []))] }
}

function newWorker(text: string, d: AppData, now: Date): Local {
  const w = newWorkerPlan(text, d, now)
  if (!w) return null
  const full = `${w.firstName} ${w.lastName}`.trim()
  if (d.workers.some((x) => x.status !== 'inactive' && `${x.firstName} ${x.lastName}`.trim() === full)) return { kind: 'say', text: `כבר יש ברשימה עובד בשם ${full}. אם זה עובד אחר, אפשר לומר שוב עם שם משפחה אחר או להוסיף אותו במסך העובדים.` }
  const phone = w.mobilePhone ? `, טלפון ${w.mobilePhone}` : ', בלי טלפון'
  const certs = w.certificationIds.map((id) => d.certifications.find((c) => c.id === id)?.name).filter(Boolean)
  const cert = certs.length ? `, הסמכה ${certs.join(' ו')}` : ''
  return { kind: 'propose', proposal: { ...normalizeProposal({}), summary: `עובד חדש: ${full}${phone}${cert}. לאשר, או שיש עוד תיקון?`, workers: [{ ...w }] } }
}

/** The first sentence of a conversation: handled here, or null for Claude. */
export function handleFree(text: string, d: AppData, L: Learned, now = new Date()): Local {
  // Read before layer 1: "לא יכול" and "לא בוצעה" are values here, not corrections.
  const done = fixed(text, d, now) ?? newWorker(text, d, now) ?? moveJob(text, d, L, now) ?? absence(text, d, L, now) ?? closeJob(text, d, L, now) ?? assignToJob(text, d, L, now)
  if (done) return done
  // Layer 1 of the templates: corrections inside the sentence, a start time, labels and filler.
  const n = normalize(text, reader(d, L, now))
  if ('claude' in n) return null
  const t = n.text
  // A start time belongs only to a new job.
  if (n.startTime) {
    const r = learnedJob(t, d, L, now, n.startTime)
    // "למי התכוונת": the sentence is read again with the full name, with its time.
    return r?.kind === 'which' ? { ...r, pending: { ...r.pending, text: `${r.pending.text} בשעה ${n.startTime}` } } : r
  }
  return freeDates(t, d, L, now) ?? learnedSick(t, d, L, now) ?? carToJob(t, d, L, now) ?? learnedJob(t, d, L, now)
}

/** A word that may be learned as filler: never a verb, an action, a question, a correction or a negation. */
const fillerOk = (w: string) =>
  w.length >= 2 &&
  !/\d/.test(w) &&
  !JOB_VERBS.has(w) &&
  !WORKER_VERBS.has(w) &&
  !NEW_WORDS.has(w) &&
  !ASSIGN.test(w) &&
  !MOVE.test(w) &&
  !NOT_CREW.test(w) &&
  !NOT_DESCRIPTION.test(w) &&
  !CORRECTION.test(w) &&
  !/^(?:עבוד[הת]|משמרת|חולה|כחולה|חולים|מחלה|פצוע|פנוי|אילוץ|חופש|רכב)$/.test(w)

/** How layer 1 reads words with this team's lists and what was learned. */
export const reader = (d: AppData, L: Learned, now: Date): Reader => {
  // Layer 1 reads only bits of the sentence, many times: without vehicles (slow to match by sound, and a
  // correction of a vehicle goes to Claude anyway). The whole sentence is read again with them after.
  return { read: (said) => find(said, d, L.aliases, now, L.protect, true), words, filler: L.filler }
}

// ---- Templates, layer 2: move a job that exists (the log, 2026-11-30; built in) ----
//
// "את העבודה של מחר באילת תעביר למחרתיים", "תזיז את העבודה בערד ליום חמישי". The day after the verb,
// said with ל, is where it goes; the rest names the one job (its place, day, kind). Anything more, or a
// job that is not exactly one, goes to Claude (or "not found", free).

// "אל תשבץ את יוסי", "בלי דני", "במקום אלי": not a worker for the job (Claude).
const NOT_CREW = /^(?:ו?אל|ו?בלי|ו?לא|חוץ|מלבד|במקום|בלעדי|ו?תוריד|להוריד|חולה|כחולה)$/
const MOVE = /^(?:ו?ת(?:עביר|זיז|דחה|קדים)י?|העבר|הזז|דחה|הקדם|להעביר|להזיז|לדחות|להקדים)$/
// Words of the request itself, with no value in them.
const MOVE_OK = /^(?:את|ה?עבודה|של|ה|לי|גם|בבקשה|אותה|ש|שיש|שקבועה|הקבועה|המתוכננת|שתוכננה)$/

function moveJob(text: string, d: AppData, L: Learned, now: Date): Local {
  const ws = words(text)
  const verbs = ws.flatMap((w, i) => (MOVE.test(w) ? [i] : []))
  if (verbs.length !== 1 || !ws.some((w) => OTHER_JOB.test(w))) return null
  const v = verbs[0]
  // Where it goes: a run after the verb, said with ל, that is a day and nothing else.
  let target: { at: number; n: number; date: string } | null = null
  for (let t = v + 1; t < ws.length && !target; t++) {
    if (!/^ל-?(?=.)/.test(ws[t])) continue
    for (let n = 1; n <= 3 && t + n <= ws.length; n++) {
      const said = [ws[t].replace(/^ל-?/, ''), ...ws.slice(t + 1, t + n)]
      // "ליום חמישי" -> "יום חמישי"; "לרביעי" -> "ברביעי" so a bare day name reads as a day.
      if (said.length === 1 && DAYS.includes(said[0])) said[0] = `ב${said[0]}`
      const f = find(said.join(' '), d, L.aliases, now, L.protect, true)
      if (f.date && !f.rest.length && !f.location && !f.shiftKindId && !f.staffing.length && !f.workerIds.length) {
        target = { at: t, n, date: f.date }
        break
      }
    }
  }
  if (!target) return null
  const source = ws.filter((_, i) => i !== v && (i < target!.at || i >= target!.at + target!.n))
  const f = find(source.join(' '), d, L.aliases, now, L.protect, true)
  if (f.workerIds.length || f.unsure.length || f.staffing.length || f.vehicle) return null
  if (!f.rest.every((w) => MOVE_OK.test(w) || FILLER.has(w))) return null
  if (!f.location && !f.date && !f.description) return null // which job: Claude knows the conversation
  const today = plus(now, 0)
  const fits = (r: { location: string; jobDescription: string; shiftDefinitionId?: string }) =>
    (!f.location || r.location === f.location) && (!f.shiftKindId || r.shiftDefinitionId === f.shiftKindId) && (!f.description || r.jobDescription.includes(f.description))
  const jobs = [
    ...d.shifts.filter((s) => !s.closure && !s.urgent && s.date >= today && (!f.date || s.date === f.date) && fits(s)),
    ...(f.date ? [] : d.pendingJobs.filter((j) => isWaiting(j, d.shifts) && fits(j))),
  ]
  const what = [f.location ? `ב${f.location}` : '', f.description ?? '', f.date ? dayText(f.date, now) : ''].filter(Boolean).join(' ')
  if (!jobs.length) return { kind: 'say', text: `לא מצאתי עבודה ${what}. אפשר לומר שוב עם המקום והיום של העבודה.` }
  if (jobs.length > 1) return null
  const job = jobs[0]
  const where = job.location || job.jobDescription.split('\n')[0].replace(/^\d+\.\s*/, '')
  const old = 'date' in job ? job.date : ''
  if (old === target.date) return { kind: 'say', text: `העבודה ב${where} כבר ${dayText(old, now)}.` }
  if (target.date < today) return null
  const crew = 'crew' in job && job.crew.length ? ' העובדים עוברים איתה.' : ''
  const summary = old
    ? `את העבודה ב${where} ${dayText(old, now)} אעביר ל${dayText(target.date, now).replace(/^ב/, '')}.${crew} לאשר, או שיש עוד תיקון?`
    : `את העבודה ב${where} שמחכה לשיבוץ אכניס ליומן ${dayText(target.date, now)}. לאשר, או שיש עוד תיקון?`
  return {
    kind: 'propose',
    proposal: { ...normalizeProposal({}), summary, editJobs: [{ id: job.id, date: target.date, shiftKindId: '', location: '', jobDescription: '', staffing: [], autoAssign: false }] },
  }
}

// ---- Vehicles: "תוסיף לעבודה בערד את רכב 678" (the user's request, 2026-11-15, built in) ----
//
// A vehicle is named by the last 3 digits of its plate, in digits or in words, maybe with its make or
// model (src/lib/vehicleRef.ts). Every read-back says the 3 digits, make and model. A make or model that
// is not that of the vehicle the digits name is corrected before the yes; two vehicles that fit: which.

const CAR_VERBS = new Set([...JOB_VERBS, 'תצרף', 'צרף', 'לצרף', 'תקצה', 'הקצה', 'תחליף', 'החלף', 'להחליף', 'תעדכן', 'עדכן', 'תן', 'תיתן', 'תביא', 'הבא', 'שייך', 'תשייך'])
// "לעבודה", "בעבודה", "העבודה": a job that exists.
const CAR_JOB = /^ו?(?:[לב]ה?|ה)עבוד(?:ה|ת)$/
// Words of a correction or of the request itself, with no value in them.
const CAR_FIX = /^(?:לא|רגע|סליחה|בעצם|טעיתי|במקום|אופס|תתקן|תקן|אלא|ל|לה|את|שיהיה|יהיה|שיצא|יצא|יוצא|גם|שם|אליה|אותו|הזה|זה|נכון|כן|יותר|טוב)$/
const carWordOk = (w: string, b: string) => CAR_VERBS.has(w) || CAR_VERBS.has(b) || CAR_JOB.test(w) || CAR_WORD.test(w) || CAR_FIX.test(w) || CAR_FIX.test(b)

type CarAnswer = { vehicle: Vehicle; note: string } | Local
const isCar = (a: CarAnswer): a is { vehicle: Vehicle; note: string } => Boolean(a && 'vehicle' in a)

/** The vehicle said: one (with a correction when its make or model was said wrong), a question, or "לא מצאתי". */
function carAnswer(text: string, ref: CarRef, d: AppData, base?: Proposal): CarAnswer {
  const pick = pickCar(ref, d.vehicles ?? [])
  if (pick.kind === 'none') return { kind: 'say', text: pick.text }
  if (pick.kind === 'many') return { kind: 'whichCar', question: pick.question, pending: { text, at: ref.at, n: ref.n, ids: pick.vehicles.map((v) => v.id), ...(base ? { base } : {}) } }
  return { vehicle: pick.vehicle, note: pick.note }
}

/** Putting a vehicle in a job that exists: what is changed and how it is said. */
function carEdit(job: { id: string; location: string; jobDescription: string; date?: string; vehicleId?: string }, v: Vehicle, note: string, d: AppData, now: Date): Proposal {
  const where = job.location || job.jobDescription.split('\n')[0].replace(/^\d+\.\s*/, '')
  const when = job.date ? ` ${dayText(job.date, now)}` : ''
  const old = job.vehicleId && job.vehicleId !== v.id ? (d.vehicles ?? []).find((x) => x.id === job.vehicleId) : undefined
  return {
    ...normalizeProposal({}),
    summary: `${note ? `${note} ` : ''}לעבודה ב${where}${when} אוסיף את רכב ${carText(v)}${old ? `, במקום רכב ${carText(old)}` : ''}. לאשר, או שיש עוד תיקון?`,
    editJobs: [{ id: job.id, date: '', shiftKindId: '', location: '', jobDescription: '', staffing: [], autoAssign: false, vehicleId: v.id }],
  }
}

/** "תוסיף לעבודה בערד מחר את רכב 678": the one job that place and day name, from today on. */
function carToJob(text: string, d: AppData, L: Learned, now: Date): Local {
  const f = find(text, d, L.aliases, now, L.protect)
  if (!f.vehicle || f.workerIds.length || f.unsure.length || f.staffing.length || f.description) return null
  if (!words(text).some((w) => CAR_JOB.test(w))) return null
  const rest = f.rest.map(bare)
  if (!f.rest.some((w, k) => CAR_VERBS.has(w) || CAR_VERBS.has(rest[k]))) return null
  if (!f.rest.every((w, k) => carWordOk(w, rest[k]))) return null
  if (!f.location && !f.date) return null // which job: Claude knows the conversation
  const today = plus(now, 0)
  const fits = (r: { location: string; shiftDefinitionId?: string }) => (!f.location || r.location === f.location) && (!f.shiftKindId || r.shiftDefinitionId === f.shiftKindId)
  const jobs = [
    ...d.shifts.filter((s) => !s.closure && s.date >= today && (!f.date || s.date === f.date) && fits(s)),
    ...(f.date ? [] : d.pendingJobs.filter((j) => isWaiting(j, d.shifts) && fits(j))),
  ]
  if (!jobs.length) {
    const what = [f.location ? `ב${f.location}` : '', f.date ? dayText(f.date, now) : ''].filter(Boolean).join(' ')
    return { kind: 'say', text: `לא מצאתי עבודה ${what}. אפשר לומר שוב עם המקום והיום של העבודה.` }
  }
  if (jobs.length > 1) return null
  const a = carAnswer(text, f.vehicle, d)
  if (!isCar(a)) return a
  const job = jobs[0]
  if (job.vehicleId === a.vehicle.id) return { kind: 'say', text: `${a.note ? `${a.note} ` : ''}רכב ${carText(a.vehicle)} כבר בעבודה הזו.` }
  return { kind: 'propose', proposal: carEdit(job, a.vehicle, a.note, d, now) }
}

/**
 * A vehicle said while a proposal made here waits for the yes ("לא, רכב 812", "תוסיף לעבודה את רכב 678"):
 * the same proposal with that vehicle, read back again. Null when it is anything more, or the proposal
 * is more than one job.
 */
export function carFix(text: string, p: Proposal, d: AppData, L: Learned, now = new Date()): Local {
  const f = find(text, d, L.aliases, now, L.protect)
  if (!f.vehicle || f.workerIds.length || f.unsure.length || f.staffing.length || f.description || f.date || f.location || f.shiftKindId) return null
  const rest = f.rest.map(bare)
  if (!f.rest.every((w, k) => carWordOk(w, rest[k]))) return null
  const others = [p.newVehicles ?? [], p.assignShiftIds, p.workers, p.listItems, p.rememberNotes, p.forgetNoteIds, p.lessons, p.setCrews, p.closeJobs, p.deleteJobIds, p.editWorkers, p.addConstraints].some((x) => x.length)
  if (others) return null
  const j = p.jobs[0]
  const e = p.editJobs[0]
  const job = p.jobs.length === 1 && !p.editJobs.length && !j.crew.length && !j.workKindIds.length && !j.nextJob.location && !j.nextJob.jobDescription && !j.note ? j : null
  const edit = !p.jobs.length && p.editJobs.length === 1 && !e.date && !e.shiftKindId && !e.location && !e.jobDescription && !e.staffing.length && !e.autoAssign ? e : null
  const target = edit ? (d.shifts.find((s) => s.id === edit.id) ?? d.pendingJobs.find((x) => x.id === edit.id)) : undefined
  if (!job && !target) return null
  const a = carAnswer(text, f.vehicle, d, p)
  // No such vehicle: said, and the proposal stays as it was.
  if (isCar(a)) return carFixed(a, job, target, d, now)
  if (a?.kind === 'say') return { kind: 'propose', proposal: { ...p, summary: `${a.text} ${p.summary}` } }
  return a
}

function carFixed(a: { vehicle: Vehicle; note: string }, job: Proposal['jobs'][number] | null, target: { id: string; location: string; jobDescription: string; date?: string; vehicleId?: string } | undefined, d: AppData, now: Date): Local {
  if (job) return { kind: 'propose', proposal: jobProposal({ date: job.date, shiftKindId: job.shiftKindId, location: job.location, jobDescription: job.jobDescription, staffing: job.staffing, autoAssign: job.autoAssign, vehicleId: a.vehicle.id }, d, now, a.note) }
  return { kind: 'propose', proposal: carEdit(target!, a.vehicle, a.note, d, now) }
}

/** The answer to "איזה מהם?": the first sentence again with that vehicle's full plate, or null when it is not clear. */
export function continueCar(text: string, p: PendingCar, d: AppData, L: Learned, now = new Date()): { text: string; local: Local } | null {
  const options = p.ids.map((id) => (d.vehicles ?? []).find((v) => v.id === id)).filter((v): v is Vehicle => Boolean(v))
  const ordinal = isYes(clean(text)) ? null : pickedOption(text, options.length)
  const v = answerCar(text, words(text), options, ordinal)
  if (!v) return null
  const said1 = words(p.text)
  const fixed1 = [...said1.slice(0, p.at), 'רכב', plateDigits(v), ...said1.slice(p.at + p.n)].join(' ')
  const local = p.base ? carFix(fixed1, p.base, d, L, now) : handleFree(fixed1, d, L, now)
  return local ? { text: fixed1, local } : null
}

// ---- One long sentence with several requests (the user's request, 2026-11-08) ----
//
// "יוסי חולה מחר ותפתח עבודה ביום שלישי בערד, ומה עם הסידור של השבוע הבא?": the parts the app knows
// are done here, free; only the part it does not know goes to Claude (with the whole sentence as
// context), and is logged so it can become free next time. Everything is read back as one proposal,
// answered by אשר or תקן. Safety as everywhere here: when the split is not clean, the whole sentence goes
// to Claude.

// Where one request ends and the next begins: punctuation (not inside "15.11"), and words that join requests.
const CHUNKS = /[,;!?]+|\.(?!\d)|\s[-–]\s/
// Two-word joiners first, so "ואחר כך" is not read as "ואחר".
const JOINERS: [RegExp, number][] = [
  [/^(?:ו?אחר|ו?אחרי)\s(?:כך|זה)$/, 2],
  [/^וחוץ\sמזה$/, 2],
  [/^(?:וגם|ואז|ובנוסף|בנוסף)$/, 1],
]
// A verb or a question word with ו in front starts a new request ("ותפתח", "ומה"). Not "ותשבץ": that is part of a job.
const STARTS = new Set([
  ...JOB_VERBS,
  ...WORKER_VERBS,
  ...['תעביר', 'תזיז', 'תסגור', 'תבטל', 'תמחק', 'תדחה', 'תשנה', 'תבדוק', 'תזכור', 'תגיד', 'תספר', 'תשלח', 'תשתף', 'תראה', 'תבקש', 'תביא', 'מה', 'מי', 'כמה', 'איפה', 'מתי', 'למה', 'איך', 'האם'],
])
// A part that starts like this corrects the part before it ("לא, ביום שלישי"): the whole sentence goes to Claude.
const CORRECTION = /^(?:לא|רגע|סליחה|בעצם|טעיתי|במקום|יותר|אופס|תתקן|תקן|אלא)$/

/** The sentence cut where a new request may begin. Joining words are dropped, "ותפתח" becomes "תפתח". */
function segments(text: string): string[] {
  const out: string[] = []
  for (const chunk of text.split(CHUNKS)) {
    let cur: string[] = []
    const ws = chunk.split(/\s+/).filter(Boolean)
    for (let i = 0; i < ws.length; i++) {
      const two = `${ws[i]} ${ws[i + 1] ?? ''}`.trim()
      const joiner = JOINERS.find(([re, n]) => re.test(n === 2 ? two : ws[i]))
      if (joiner) {
        if (cur.length) out.push(cur.join(' '))
        cur = []
        i += joiner[1] - 1
        continue
      }
      const w = ws[i]
      if ((cur.length || out.length) && w.length > 2 && w.startsWith('ו') && STARTS.has(w.slice(1)) && !ASSIGN.test(w)) {
        if (cur.length) out.push(cur.join(' '))
        cur = [w.slice(1)]
        continue
      }
      cur.push(w)
    }
    if (cur.length) out.push(cur.join(' '))
  }
  return out
}

export interface Split {
  known: { text: string; local: Extract<NonNullable<Local>, { kind: 'propose' | 'say' }> }[]
  unknown: string[] // in the order said
}

/** A part the app does by itself, with nothing to ask: a proposal, or a spoken answer. */
function knownPart(text: string, d: AppData, L: Learned, now: Date): Split['known'][number] | null {
  const local = handleFree(text, d, L, now)
  return local && (local.kind === 'propose' || local.kind === 'say') ? { text, local } : null
}

/**
 * A sentence handleFree did not do as a whole, cut into the requests in it: which ones the app does
 * here and which go to Claude. Null when it is one request, when no part is known, or when a part
 * looks like a correction or a lone detail of another part (then all of it goes to Claude).
 */
export function splitFree(text: string, d: AppData, L: Learned, now = new Date()): Split | null {
  const segs = segments(text) // one segment: only a "ו" with every piece known can split it
  const known: Split['known'] = []
  const unknown: string[] = []
  const addUnknown = (seg: string) => {
    // "יוסי ודני חולים מחר" is not two requests: a "ו" with a name splits only when every piece is known.
    const pieces = seg.split(/\s+(?=ו(?!תשבץ|שבץ|תשבצי)[^\s]{2,})/)
    const parts = pieces.length > 1 ? pieces.map((x, k) => knownPart(k ? x.slice(1) : x, d, L, now)) : []
    if (parts.length && parts.every(Boolean)) known.push(...(parts as Split['known']))
    else unknown.push(seg)
  }
  for (let i = 0; i < segs.length; ) {
    let j = segs.length - 1
    let part: Split['known'][number] | null = null
    for (; j >= i; j--) {
      if (i === 0 && j === segs.length - 1) continue // the whole sentence was already tried
      part = knownPart(segs.slice(i, j + 1).join(' '), d, L, now)
      if (part) break
    }
    if (part) {
      known.push(part)
      i = j + 1
    } else {
      addUnknown(segs[i])
      i++
    }
  }
  if (!known.length) return null
  for (const seg of unknown) {
    const ws = words(seg)
    if (CORRECTION.test(ws[0] ?? '')) return null
    // Only details (a day, a place, a certification) and no action: it belongs to a part next to it.
    const f = find(seg, d, L.aliases, now, L.protect)
    if (!f.rest.some((w) => !FILLER.has(w) && !FILLER.has(bare(w)))) return null
  }
  // Two adjacent unknown parts are one request for Claude.
  return { known, unknown }
}

const ASK_END = /\s*(?:לאשר|האם לאשר|מאשר)[^.?!]*\?\s*$/
/** Several summaries said as one, ending once with the question. */
export function joinSummaries(summaries: string[]): string {
  const parts = summaries.map((s) => s.replace(ASK_END, '').trim()).filter(Boolean).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`))
  return `${parts.join(' ')} לאשר, או שיש עוד תיקון?`
}

/** Several proposals as one: every list joined, the summaries said as one. */
export function mergeProposals(ps: Proposal[]): Proposal {
  const out = normalizeProposal({}) as unknown as Record<string, unknown>
  for (const p of ps) for (const [k, v] of Object.entries(p)) if (Array.isArray(v)) out[k] = [...((out[k] as unknown[]) ?? []), ...v]
  out.summary = joinSummaries(ps.map((p) => p.summary))
  return out as unknown as Proposal
}

/** What the known parts come to: what to say, and one proposal (or none). */
export function knownResult(split: Split): { says: string[]; proposal: Proposal | null } {
  const says = split.known.flatMap((k) => (k.local.kind === 'say' ? [k.local.text] : []))
  const ps = split.known.flatMap((k) => (k.local.kind === 'propose' ? [k.local.proposal] : []))
  return { says, proposal: ps.length ? mergeProposals(ps) : null }
}

/** The turn Claude gets for the unknown parts: only them to do, the whole sentence as context. */
export function claudePart(split: Split, full: string): string {
  const done = split.known.map((k) => `"${k.text}"`).join(', ')
  return `${split.unknown.join('. ')}

(את שאר המשפט האפליקציה כבר עושה בעצמה: ${done}. אל תעשה אותם ואל תכלול אותם בהצעה. כל המשפט, להקשר בלבד: "${full}")`
}

// ---- Why a sentence went to Claude (the "what went to Claude" log, src/lib/claudeLog.ts) ----

/**
 * For a first sentence that handleFree did not do: why not, and what the free path did understand.
 * Written for the developer who reads the log and teaches the next action (skill free-commands), so in English.
 */
export function whyNotFree(said: string, d: AppData, L: Learned, now = new Date()): { reason: string; understood: string } {
  const n = normalize(said, reader(d, L, now))
  if ('claude' in n) return { reason: `layer 1 (corrections, time, labels): ${n.claude}`, understood: whyNotFreeText(said, d, L, now).understood }
  return whyNotFreeText(n.text, d, L, now)
}
function whyNotFreeText(text: string, d: AppData, L: Learned, now: Date): { reason: string; understood: string } {
  const f = find(text, d, L.aliases, now, L.protect)
  const rest = f.rest.map(bare)
  const q = (ws: string[]) => ws.map((w) => `"${w}"`).join(', ')
  const workerName = (id: string) => d.workers.find((x) => x.id === id)?.firstName ?? id
  const parts = [
    f.workerIds.length ? `workers: ${f.workerIds.map(workerName).join(', ')}` : '',
    f.unsure.length ? `names close to more than one worker: ${f.unsure.map((u) => u.ids.map(workerName).join('/')).join('; ')}` : '',
    f.date ? `date: ${f.date}` : '',
    f.location ? `place: ${f.location}` : '',
    f.shiftKindId ? `kind: ${d.shiftDefinitions.find((s) => s.id === f.shiftKindId)?.name ?? f.shiftKindId}` : '',
    f.staffing.length ? `certifications: ${f.staffing.map((s) => `${s.count} ${s.certId ? (d.certifications.find((c) => c.id === s.certId)?.name ?? s.certId) : 'any worker'}`).join(', ')}` : '',
    f.description ? `job type: ${f.description}` : '',
    f.vehicle ? `vehicle: ${f.vehicle.digits || f.vehicle.said.join(' ')} (${f.vehicle.ids.length} fit${f.vehicle.wrong.length ? `, make/model said wrong: ${f.vehicle.wrong.join(' ')}` : ''})` : '',
    f.rest.length ? `not understood: ${q(f.rest)}` : '',
  ]
  const understood = parts.filter(Boolean).join('; ') || 'nothing'
  const out = (reason: string) => ({ reason, understood })
  const extra = (action: Set<string>) => f.rest.filter((_, k) => !action.has(rest[k]) && !ASSIGN.test(rest[k]))

  const tw = words(text.replace(PHONE, ' '))
  if (tw.some((w) => WORKER_VERBS.has(w)) && tw.some((w) => /^(?:ו?ה?|ל)עובד(?:ת|ים|ות)?$/.test(w))) {
    if ((text.match(PHONE) ?? []).length > 1) return out('new worker: more than one phone number (several workers?)')
    if (tw.some((w) => /^(?:ו?ה?עובדים|ו?ה?עובדות|העובד|העובדת|לעובד|לעובדת)$/.test(w))) return out('new worker: speaks of several workers or of one that exists')
    return out('new worker: the name is not one to three words in a row, or there is a date, kind, job type or a count of a certification')
  }
  if (said(L.sick.words, rest)) {
    if (f.workerIds.length > 1 || f.unsure.length > 1) return out('sick: more than one worker named')
    if (f.location || f.staffing.length || f.shiftKindId || f.description) return out('sick: the sentence also has a place, certification, job kind or job type')
    const more = extra(new Set(L.sick.words.flat()))
    if (more.length) return out(`sick: words not learned for sickness: ${q(more)}`)
    if (f.date && f.date < plus(now, 0)) return out('sick: the date is in the past')
    if (L.sick.needsDate && !f.date) return out('sick: no date said')
    return out('sick: not understood')
  }
  if (f.vehicle && words(text).some((w) => CAR_JOB.test(w))) return out('vehicle to a job that exists: needs a verb and a place or a day that match exactly one job, and no other words')
  if (words(text).some((w) => OTHER_JOB.test(w))) return out('job: speaks of a job that exists ("העבודה") or of several jobs: changing jobs is not learned yet')
  if (jobSaid(f, text, L)) {
    if (f.workerIds.length || f.unsure.length) {
      const ws = words(text)
      if (!f.date) return out('job: names a worker but has no day (a worker goes only into a dated job)')
      if (ws.some((w) => NOT_CREW.test(w))) return out('job: names a worker with "not", "without" or "instead of"')
      if (f.staffing.length && !ws.some((w) => /^ו?עוד$/.test(w))) return out('job: names a worker and a count without "עוד" (is he one of them?)')
    }
    const more = f.rest.filter((w, k) => !isJobWord(w, rest[k], L))
    if (f.description && more.length) return out(`job: words besides the known job type: ${q(more)}`)
    if (more.some((w) => NOT_DESCRIPTION.test(w) || NOT_DESCRIPTION.test(bare(w)))) return out(`job: a question or another action in it: ${q(more)}`)
    if (more.some((w) => /^\d+$/.test(w))) return out(`job: a number not tied to a known certification or place: ${q(more)}`)
    return out(`job: unknown words not standing together: ${q(more)}`)
  }
  const learnedAs = `job (built-in verbs + ${L.job.words.length} examples), sick (${L.sick.words.length} phrasings)`
  return out(`no learned action matches (learned: ${learnedAs})`)
}

// ---- How many turns were free this month (shown on the assistant screen, kept on this device) ----

const USAGE_KEY = 'assistant.usage'
export interface Usage {
  month: string
  free: number
  paid: number
}

export function usage(now = new Date()): Usage {
  const month = iso(now).slice(0, 7)
  try {
    const u = JSON.parse(localStorage.getItem(USAGE_KEY) ?? 'null') as Usage | null
    if (u && u.month === month) return u
  } catch {
    // no storage
  }
  return { month, free: 0, paid: 0 }
}

export function countTurn(kind: 'free' | 'paid', now = new Date()): Usage {
  const u = usage(now)
  const next = { ...u, [kind]: u[kind] + 1 }
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(next))
  } catch {
    // no storage: counts until reload
  }
  return next
}

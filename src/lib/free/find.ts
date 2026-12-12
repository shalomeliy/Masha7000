import type { AppData } from '../assistant'
import { nameDistance, nameLimit } from '../nameMatch'
import { readCar, type CarRef } from '../vehicleRef'
import { words, singular, DAYS, NUMBERS, JOB_VERBS, FILLER, COMMON, iso, plus, bare } from './words'

// Shift types of a team by hours that are also a time of day: with a prefix ("בערב") they are not the type.
const PART_NAMES = ['בוקר', 'צהריים', 'ערב']

// Words that name the same certification: one called by any of them is found by the others
// ("2 מטפסים" asks for the certification "טיפוס").
const SAME_CERT = [['מטפס', 'טפסן', 'טיפוס']]
// A place that asks for no certification, said as it was when "כללי" was a role: "2 כללי".
const ANY_WORKER = /^(?:כללי|כלליים)$/
/** True when the word is one word of a longer certification name: "מטפס" in "מנהל צוות מטפסים". */
export const partOfLonger = (word: string, certId: string, d: AppData) => {
  const rw = words(d.certifications.find((c) => c.id === certId)?.name ?? '')
  return rw.length > 1 && rw.some((w) => singular(w) === word)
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

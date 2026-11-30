// Layer 1 of the voice templates (docs/specs/voice-templates.md, spike docs/spikes/voice-templates.md):
// before the free path reads a sentence, this pass resolves corrections said inside it ("מחר, לא, בעצם
// מחרתיים": the last value of a kind wins), reads a start time ("בשעה 7", "בשבע בערב"), drops label words
// ("מהות העבודה זה", "המיקום זה") and filler, and hands the free path a clean sentence. Anything it is not
// sure about (a correction with no value after it, two different values of one kind) goes to Claude.
import type { Found } from './freeCommands'

/** How the free path reads a sentence (`find` with the team's lists) and cuts it into words. */
export interface Reader {
  read: (said: string) => Found
  words: (said: string) => string[]
  filler?: Set<string> // learned from repeats (templates layer 3)
}

export type Norm = { text: string; startTime?: string; notes: string[] } | { claude: string }

// Words that start a correction. "אתה יודע מה" is one, said as three words.
const MARK = /^(?:לא|בעצם|רגע|סליחה|טעיתי|אופס|במקום|אלא|תתקן|תקן)$/
const MARK3 = /^אתה יודע מה$/
// Soft words: a correction when a value of the same kind comes before and after, otherwise only filler
// (the owner, 2026-11-30: "רגע" is a filler word, never the job's description).
const SOFT = /^(?:רגע|אה|אהה|אמ|אממ|אממם|אהמ)$/
// Filler that changes nothing in a command (on top of the free path's own).
const FILL = new Set(['תקשיב', 'תשמע', 'אנחנו', 'אז', 'עכשיו', 'בסדר', 'כזה', 'ככה', 'שם', 'בשביל', 'אצלנו'])
const FILL2 = [/^את זה$/, /^יש לי$/, /^אני רוצה$/, /^אני צריך$/]
// A verb said with ש in front ("שתפתח", "שתכניס"): the verb.
const VERB = /^ש(ת(?:פתח|כניס|וסיף|ייצר|יצור|שבץ|רשום|קבע|שים)י?)$/
// Label words: they say which value comes next, and are not a value or an action themselves.
const LABELS: [RegExp, string][] = [
  [/^(?:ו?ה?מהות(?: ה?עבודה)?|ו?ה?תיאור(?: ה?עבודה)?)(?: (?:זה|היא|הוא))?$/, 'description'],
  [/^(?:ו?ה?מיקום(?: של ה?עבודה)?|ו?ה?מקום(?: של ה?עבודה)?)(?: (?:זה|הוא|היא))?$/, 'location'],
]
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
const MONTH = /^ל?(?:ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)$/
const HOURS: Record<string, number> = { אחת: 1, שתיים: 2, שלוש: 3, ארבע: 4, חמש: 5, שש: 6, שבע: 7, שמונה: 8, תשע: 9, עשר: 10, 'אחת עשרה': 11, 'שתים עשרה': 12 }
const PM = /^(?:ב|אחר ה?|אחה)?(?:ערב|צהריים|צהרים)$/

/** A start time at ws[i]: [how many words, "HH:MM"], or null. */
function timeAt(ws: string[], i: number): [number, string] | null {
  const w = ws[i]
  let n = 0
  let h = -1
  let m = 0
  const num = (s: string) => {
    const t = /^(\d{1,2})(?::(\d{2}))?$/.exec(s)
    if (t) return [Number(t[1]), Number(t[2] ?? 0)]
    return HOURS[s] !== undefined ? [HOURS[s], 0] : null
  }
  if (/^ב?שעה$/.test(w)) {
    const v = num((ws[i + 1] ?? '').replace(/^-/, ''))
    if (!v) return null
    ;[h, m] = v
    n = 2
  } else {
    // "ב-7", "ב 7", "ב7:30", "בשבע": a number up to 23 right after ב, not a date ("ב-7 לדצמבר") or a place number (3+ digits).
    const glued = /^ב-?(.+)$/.exec(w)
    const after = glued ? glued[1] : w === 'ב' ? ws[i + 1] ?? '' : ''
    const v = after ? num(after) : null
    if (!v || v[0] > 23) return null
    ;[h, m] = v
    n = glued ? 1 : 2
    if (MONTH.test(ws[i + n] ?? '') || /^\d/.test(ws[i + n] ?? '')) return null
  }
  // "בשבע בערב": afternoon/evening.
  if (PM.test(ws[i + n] ?? '') || (ws[i + n] === 'אחר' && /^ה?צהריים$/.test(ws[i + n + 1] ?? ''))) {
    if (h < 12) h += 12
    n += ws[i + n] === 'אחר' ? 2 : 1
  } else if (/^ב?בוקר$/.test(ws[i + n] ?? '')) n += 1
  if (h > 23 || m > 59) return null
  return [n, `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`]
}

type Kind = 'date' | 'shiftKindId' | 'location' | 'staffing' | 'time' | 'workers' | 'vehicle'
/** What a few words alone are, when they are exactly one value and nothing else. */
function kindOf(part: string[], r: Reader): Kind | null {
  const kinds = kindsOf(part, r)
  return kinds.length === 1 ? kinds[0] : null
}
function kindsOf(part: string[], r: Reader): Kind[] {
  if (!part.length) return []
  if (timeAt(part, 0)?.[0] === part.length) return ['time']
  const f = r.read(part.join(' '))
  if (f.rest.length || f.unsure.length) return []
  const kinds: Kind[] = []
  if (f.date) kinds.push('date')
  if (f.shiftKindId) kinds.push('shiftKindId')
  if (f.location) kinds.push('location')
  if (f.staffing.length) kinds.push('staffing')
  if (f.workerIds.length) kinds.push('workers')
  if (f.vehicle) kinds.push('vehicle')
  return kinds
}

export function normalize(text: string, reader: Reader): Norm {
  // The same few words are read many times below: read each once.
  const seen = new Map<string, Found>()
  const r: Reader = { words: reader.words, filler: reader.filler, read: (s) => seen.get(s) ?? (seen.set(s, reader.read(s)), seen.get(s)!) }
  let ws = r.words(text)
  // A count of a certification or of workers ("שני מטפסים"), the way the team's lists and learned words read it.
  const countWord = (w: string) => r.read(`2 ${w}`).staffing.length > 0
  const notes: string[] = []
  // 1. Filler, verbs with ש, "למחר".
  const out: string[] = []
  for (let i = 0; i < ws.length; i++) {
    const two = `${ws[i]} ${ws[i + 1] ?? ''}`
    if (FILL2.some((re) => re.test(two))) {
      i++
      continue
    }
    if (FILL.has(ws[i]) || r.filler?.has(ws[i])) continue
    const v = VERB.exec(ws[i])
    if (v) {
      out.push(v[1])
      continue
    }
    // "ב-7 לדצמבר", "26 לנובמבר", "2 ל-12": a date with its month.
    const day = /^(?:ב-?)?(\d{1,2})$/.exec(ws[i])
    const mon = MONTHS.indexOf((ws[i + 1] ?? '').replace(/^ל-?/, '')) + 1 || (/^ל-?(\d{1,2})$/.exec(ws[i + 1] ?? '')?.[1] ? Number(/^ל-?(\d{1,2})$/.exec(ws[i + 1])![1]) : 0)
    if (day && mon >= 1 && mon <= 12 && Number(day[1]) <= 31) {
      out.push(`${day[1]}.${mon}`)
      i++
      continue
    }
    // "יום שני מטפסים" / "לילה שני מטפסים" before a certification: the kind and "2 מטפסים", not Monday.
    if (/^ב?(?:יום|לילה)$/.test(ws[i]) && ws[i + 1] === 'שני' && countWord(ws[i + 2] ?? '')) {
      out.push(ws[i], '2')
      i++
      continue
    }
    if (/^ל(?:מחר(?:תיים)?|היום)$/.test(ws[i])) {
      out.push(ws[i].slice(1))
      continue
    }
    out.push(ws[i])
  }
  ws = out
  // "אני צריך עבודה ..." with no verb: the same as "תפתח עבודה".
  if (/(?:^| )צריך(?: |,|$)/.test(text) && ws.some((x) => /^ו?עבודה$/.test(x)) && !ws.some((x) => /^ת(?:פתח|כניס|וסיף|ייצר|יצור|רשום|קבע|שים)$/.test(x))) ws = ['תפתח', ...ws]

  // 2. Corrections: marker(s), then one value; the value of the same kind before it is dropped.
  for (let i = 0; i < ws.length; i++) {
    let k = i
    while (k < ws.length && (MARK.test(ws[k]) || SOFT.test(ws[k]) || MARK3.test(ws.slice(k, k + 3).join(' ')))) k += MARK.test(ws[k]) || SOFT.test(ws[k]) ? 1 : 3
    if (k === i) continue
    const soft = ws.slice(i, k).every((w) => SOFT.test(w))
    const asFiller = () => {
      ws = [...ws.slice(0, i), ...ws.slice(k)]
      i--
    }
    // The new value: the longest run of 1-4 words right after the markers that is one value.
    let len = 0
    let kind: Kind | null = null
    for (let n = 1; n <= Math.min(4, ws.length - k); n++) {
      kind = kindOf(ws.slice(k, k + n), r)
      if (kind) {
        len = n
        break
      }
    }
    if (!kind && soft) {
      asFiller()
      continue
    }
    if (!kind) {
      // "לא" before a known value-less phrase ("לא יודע", "לא חולה") is not a correction this pass understands.
      return { claude: `a correction word ("${ws.slice(i, k).join(' ')}") not followed by a value` }
    }
    // The old value: nearest run before the markers that is the same kind.
    let dropped = false
    for (let end = i; end > 0 && !dropped; end--) {
      for (let n = Math.min(4, end); n >= 1; n--) {
        if (kindOf(ws.slice(end - n, end), r) === kind) {
          notes.push(`תוקן: "${ws.slice(end - n, end).join(' ')}" -> "${ws.slice(k, k + len).join(' ')}"`)
          ws = [...ws.slice(0, end - n), ...ws.slice(end, i), ...ws.slice(k)]
          i = end - n - 1
          dropped = true
          break
        }
      }
    }
    if (!dropped && soft) {
      asFiller()
      continue
    }
    if (!dropped) return { claude: `a correction ("${ws.slice(k, k + len).join(' ')}") with nothing of its kind before it` }
  }

  // 2b. Two different values of one kind with no correction between them ("מחר ... ב-7 לדצמבר"): Claude.
  const values: Record<'date' | 'location' | 'shiftKindId', Set<string>> = { date: new Set(), location: new Set(), shiftKindId: new Set() }
  for (let i = 0; i < ws.length; i++) {
    // The shortest run that is one value: a longer one may hide two ("בערד 17 במצפה רמון" reads as one place).
    for (let n = 1; n <= Math.min(4, ws.length - i); n++) {
      const part = ws.slice(i, i + n)
      // "ביום" before a day name is part of the day, not a day job.
      if (n === 1 && /^[בל]?יום$/.test(part[0]) && DAYS.includes((ws[i + 1] ?? '').replace(/^[בל]/, ''))) continue
      let ks = kindsOf(part, r)
      // "ביום שלישי" is a day, not a day job. Other runs count only when they are one value.
      if (ks.length === 2 && ks.includes('date') && ks.includes('shiftKindId') && n === 2 && /^ב?יום$/.test(part[0])) ks = ['date']
      if (ks.length !== 1) continue
      const k = ks[0]
      if (k === 'date' || k === 'location' || k === 'shiftKindId') values[k].add(String(r.read(part.join(' '))[k]))
      i += n - 1
      break
    }
  }
  for (const [k, v] of Object.entries(values)) if (v.size > 1) return { claude: `two different values of ${k}: ${[...v].join(', ')}` }

  // 3. A start time: one only (two different = Claude).
  let startTime: string | undefined
  for (let i = 0; i < ws.length; i++) {
    const t = timeAt(ws, i)
    if (!t) continue
    if (startTime && startTime !== t[1]) return { claude: 'two start times' }
    startTime = t[1]
    ws = [...ws.slice(0, i), ...ws.slice(i + t[0])]
    i--
  }

  // 4. Labels.
  for (let i = 0; i < ws.length; i++) {
    for (let n = 6; n >= 1; n--) {
      const phrase = ws.slice(i, i + n).join(' ')
      const label = LABELS.find(([re]) => re.test(phrase))
      if (!label) continue
      ws = [...ws.slice(0, i), ...ws.slice(i + n)]
      // "המיקום זה חולון": the place is said like "בחולון".
      if (label[1] === 'location' && ws[i] && !/^ב/.test(ws[i])) ws[i] = `ב${ws[i]}`
      i--
      break
    }
  }
  return { text: ws.join(' '), ...(startTime ? { startTime } : {}), notes }
}

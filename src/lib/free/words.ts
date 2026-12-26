export const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
export const NUMBERS: Record<string, number> = {
  אחד: 1, אחת: 1, שניים: 2, שני: 2, שתיים: 2, שתי: 2, שלושה: 3, שלוש: 3, שלושת: 3, ארבעה: 4, ארבע: 4, חמישה: 5, חמש: 5, שישה: 6, שש: 6,
}
// Built in, from the first time (the user's request, 2026-11-07): any of these verbs with "עבודה", or
// "עבודה חדשה", opens a new job. Learned phrasings add to them.
export const JOB_VERBS = new Set(
  ['תפתח', 'פתח', 'תפתחי', 'תפתחו', 'לפתוח', 'פתוח', 'נפתח', 'תייצר', 'תייצרי', 'תייצרו', 'תיצור', 'צור', 'ליצור', 'יצור', 'תכניס', 'הכנס', 'תכניסי', 'להכניס', 'הכניס', 'תוסיף', 'הוסף', 'תוסיפי', 'להוסיף', 'הוסיף', 'תרשום', 'רשום', 'תרשמי', 'לרשום', 'תקבע', 'קבע', 'תקבעי', 'לקבוע', 'קבוע', 'תשים', 'שים', 'תגדיר'],
)
export const NEW_WORDS = new Set(['חדשה', 'חדש'])
// Words that never start a job's description: questions and other actions (they go to Claude).
export const NOT_DESCRIPTION = /^(?:מה|מי|כמה|איפה|מתי|למה|איך|איזה|איזו|אילו|האם|תעביר|העבר|תזיז|הזז|תסגור|סגור|תבטל|בטל|תמחק|מחק|תדחה|דחה|תשנה|שנה|תבדוק|בדוק|תזכור|לא|אל|חולה|כחולה)$/
// A description that starts with ב ("בדיקת מצלמות") is not a place.
export const WORK_START = /^(?:בדיק|בני|ביצוע|ביקור|בירור|בטיחות|בקר|ברז|בסיס|בידוד|ביוב|בור)/

// "העבודה" is a job that exists, "עבודות" more than one: not one new job.
export const OTHER_JOB = /^(?:ו?ה|של|ו?ב|ו?ל)עבוד(?:ה|ות)$|^ו?עבודות$/
// Small words that carry no meaning in a command.
export const FILLER = new Set(['לי', 'את', 'עם', 'של', 'גם', 'ו', 'אני', 'צריך', 'רוצה', 'בבקשה', 'יש', 'עוד', 'ועוד', 'כולל', 'אתר', 'ה', 'אחד', 'אחת', 'הוא', 'היא', 'תודה', 'טוב', 'אוקיי'])
// Words that are never a worker's name, even when one sounds close ("חולה" is not "חולדה").
const NOT_NAMES = ['מישהו', 'מישהי', 'כולם', 'אף', 'הבן', 'הבת', 'הילד', 'הילדה', 'אשתי', 'בעלי', 'אמא', 'אבא', 'הם', 'הן', 'אתה', 'את', 'שלי', 'שלו', 'שלה']
export const COMMON = new Set([
  ...NOT_NAMES,
  ...['חולה', 'כחולה', 'חולים', 'חולות', 'מחלה', 'במחלה', 'עבודה', 'עבודות', 'עבודת', 'תפתח', 'פתח', 'תפתחי', 'תשבץ', 'שבץ', 'תסגור', 'תעביר', 'תבטל', 'תזיז', 'חדשה', 'חדש', ...JOB_VERBS],
  ...['לילה', 'יום', 'היום', 'מחר', 'מחרתיים', 'עד', 'בעוד', 'ימים', 'יומיים', 'שבוע', 'שבועיים', 'הקרוב', 'הבא', 'הבאה', 'חופש', 'חופשה', 'מילואים', 'אילוץ', 'לינה', 'בוקר', 'צהריים', 'ערב', 'משמרת'],
])

// Words that mean "assign people to it too".
export const ASSIGN = /^(?:ו?תשבץ|ו?שבץ|ו?תשבצי|מישהו|אנשים)$/

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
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
export const singular = (w: string) =>
  w
    .replace(/(?:ים|ות)$/, '')
    .replace(/א$/, 'אי')
    .replace(/[כמנפצ]$/, (c) => FINAL[c])

/** "היום", "מחר", "ביום שלישי 10.11": how a date is said back. */
export function dayText(date: string, now: Date): string {
  if (date === plus(now, 0)) return 'היום'
  if (date === plus(now, 1)) return 'מחר'
  const d = new Date(`${date}T12:00:00`)
  return `ביום ${DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`
}

/** A number or a date written in digits: always a value. */
export const isValue = (w: string) => /\d/.test(w)

/** True when all the action words of one learned example were said. */
export const said = (examples: string[][], rest: string[]) => examples.some((ws) => ws.length > 0 && ws.every((w) => rest.includes(w)))

export function clean(s: string): string {
  return s
    .replace(/[?!.,״"׳']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:היי|הי|שלום|טוב|אוקיי|אוקי|יאללה)\s+/, '')
    .replace(/\s+(?:בבקשה|תודה|רגע|עכשיו)$/, '')
    .replace(/^(?:בבקשה|אפשר|תוכלי|תוכל)\s+/, '')
}

export const WORKER_VERBS = new Set(['תוסיף', 'הוסף', 'תוסיפי', 'להוסיף', 'תכניס', 'הכנס', 'תכניסי', 'להכניס', 'תרשום', 'רשום', 'תרשמי', 'לרשום', 'תפתח', 'פתח', 'תייצר', 'תיצור', 'צור', 'תקלוט', 'קלוט', 'לקלוט', 'תשים', 'שים'])

export const PHONE = /(?:\+972|0)(?:[\s-]?\d){8,9}(?!\d)/g

// "אל תשבץ את יוסי", "בלי דני", "במקום אלי": not a worker for the job (Claude).
export const NOT_CREW = /^(?:ו?אל|ו?בלי|ו?לא|חוץ|מלבד|במקום|בלעדי|ו?תוריד|להוריד|חולה|כחולה)$/
export const MOVE = /^(?:ו?ת(?:עביר|זיז|דחה|קדים)י?|העבר|הזז|דחה|הקדם|להעביר|להזיז|לדחות|להקדים)$/

// A part that starts like this corrects the part before it ("לא, ביום שלישי"): the whole sentence goes to Claude.
export const CORRECTION = /^(?:לא|רגע|סליחה|בעצם|טעיתי|במקום|יותר|אופס|תתקן|תקן|אלא)$/

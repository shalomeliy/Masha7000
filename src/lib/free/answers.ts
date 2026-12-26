import type { AppData, Screen } from '../assistant'
import { dailyReport, reportSpeech } from '../dailyReport'
import { HINTS, type Hint } from '../hint'
import { workerState } from '../workerState'
import { plus, clean, dayText } from './words'
import type { Local } from './types'
import { find } from './find'
import { equipmentAnswer } from './equipmentAnswers'

const SCREENS: [RegExp, Screen][] = [
  [/^(?:ה)?(?:יומן|לוח|לוח העבודות|לוח זמנים)$/, 'calendar'],
  [/^(?:ה)?(?:שיבוץ|לשיבוץ|עבודות לשיבוץ|עבודות שמחכות|רשימת ההמתנה)$/, 'toSchedule'],
  [/^(?:ה)?(?:עובדים|רשימת העובדים|רשימת עובדים|צוות)$/, 'workers'],
  [/^(?:ה)?(?:ארכיון|היסטוריה|דוחות)$/, 'archive'],
  [/^(?:ה)?(?:הגדרות)$/, 'settings'],
  [/^(?:ה)?(?:יומן אישי|יומן שלי|יומן האישי|יומן האישי שלי)$/, 'journal'],
  [/^(?:ה)?(?:ציוד|ציוד המחלקה|רשימת הציוד|רשימת ציוד|מלאי ציוד)$/, 'equipment'],
  [/^(?:ה)?(?:רכבים|רשימת הרכבים|רשימת רכבים|צי הרכב)$/, 'vehicles'],
]
const SCREEN_NAME: Record<Screen, string> = { calendar: 'היומן', toSchedule: 'העבודות שמחכות ביומן', workers: 'העובדים', archive: 'הארכיון', settings: 'ההגדרות', journal: 'היומן האישי', vehicles: 'הרכבים', equipment: 'הציוד' }

const BUTTONS: [RegExp, Hint, string][] = [
  [/^(?:תשלח|תשתף|שלח|שתף|תפיץ)(?: לי)?(?: לצוות| לעובדים| לקבוצה)? (?:את )?(?:ה)?(?:שבוע|סידור|סידור השבועי|סידור העבודה|סידור העבודה השבועי|סידור של השבוע|לוח של השבוע)(?: בווטסאפ| בוואטסאפ| לצוות| לעובדים| לקבוצה)*$/, 'shareWeek', 'הנה הכפתור לשליחת הסידור.'],
  // "תשלח לעובדים את היומן / הקישור ליומן / הפורטל" (2026-12-25): the link where each worker sees and adds his own shifts.
  [/^(?:תשלח|תשתף|שלח|שתף|תפיץ)(?: לי)?(?: לצוות| לעובדים| לקבוצה)? (?:את )?(?:ה)?(?:(?:קישור|לינק) )?(?:ל|של )?(?:ה)?(?:יומן(?: לעובדים| של העובדים| שלהם)?|פורטל(?: לעובדים| של העובדים| העובדים)?|משמרות(?: לעובדים| שלהם)?)(?: בווטסאפ| בוואטסאפ| לצוות| לעובדים| לקבוצה)*$/, 'workerCalendar', 'הנה הכפתור לשליחת הקישור ליומן של העובדים.'],
  [/^(?:(?:תפתח|פתח|יש לי|צריך|תוסיף)(?: לי)? )?(?:עבודה )?(?:דחופה|קריאה דחופה|עבודה דחופה)$/, 'newJob', 'הכפתור של עבודה דחופה הוסר. הנה הכפתור לעבודה חדשה.'],
  [/^(?:(?:תבקש|בקש|תשלח|שלח|תשתף|שתף|תפיץ|תיצור|צור)(?: לי)?(?: מה(?:עובדים|צוות))? (?:את )?(?:ה)?(?:טופס )?(?:ה)?(?:אילוצים|אילוץ)(?: השבועי| השבועיים)?(?: מה(?:עובדים|צוות)| לצוות| לעובדים| לקבוצה| בווטסאפ| בוואטסאפ)*)$/, 'requestConstraints', 'הנה הכפתור לבקשת אילוצים.'],
  [/^(?:תשלח|שלח|תן לי|תביא לי|תיצור|צור)(?: לי)? (?:את )?(?:ה)?(?:קישור|לינק) (?:ה)?(?:הצטרפות|להצטרפות|לעובד חדש)$/, 'joinLink', 'הנה הקישור להצטרפות.'],
]

/** The fixed core: screens, the assistant's buttons, who works on a day. */
export function fixed(text: string, d: AppData, now: Date): Local {
  const s = clean(text)
  if (!s || s.split(' ').length > 9) return null
  const open = /^(?:(?:תפתח|פתח|תפתחי|תראה|הראה|תציג|לך|תעבור|עבור|תעביר|קח)(?: לי(?= |$)| אותי)?(?: את| ל| אל| למסך| למסך של)? ?)?(.+)$/.exec(s)
  if (open) {
    const target = open[1].replace(/^(?:מסך |מסך ה|את )/, '').replace(/^ל(?=יומן|עובדים|הגדרות|ארכיון)/, '')
    for (const [re, screen] of SCREENS) if (re.test(target)) return { kind: 'open', screen, text: `פותח את ${SCREEN_NAME[screen]}.` }
  }
  for (const [re, hint, text] of BUTTONS) if (re.test(s)) return { kind: 'open', screen: HINTS[hint], hint, text }
  const gear = equipmentAnswer(s, d, plus(now, 0))
  if (gear) return gear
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
  // "מי פנוי מחר / ביום שלישי" (the log, 2026-11-23, 11-30, 12-03: three times): fit workers with no job that day.
  const free = /^מי (?:פנוי|פנויים|זמין|זמינים)(?: (.+))?$/.exec(s)
  if (free) {
    const f = free[1] ? find(free[1], d, {}, now) : null
    const date = f ? f.date : plus(now, 0)
    if (date && date >= plus(now, 0) && (!f || (!f.rest.length && !f.location && !f.workerIds.length && !f.unsure.length && !f.staffing.length && !f.vehicle)))
      return { kind: 'say', text: whoFree(date, d, now) }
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

/** "Who is free" on a day: fit workers (not sick, away or inactive) in no crew that day. shortcut: a night job from the day before is not counted, upgrade with busyWith if it matters. */
export function whoFree(date: string, d: AppData, now: Date): string {
  const when = dayText(date, now)
  const busy = new Set(d.shifts.filter((x) => x.date === date).flatMap((x) => x.crew.map((c) => c.workerId)))
  const names = d.workers.filter((w) => workerState(w, date).id === 'fit' && !busy.has(w.id)).map((w) => `${w.firstName} ${w.lastName}`.trim())
  if (!names.length) return `${when} אין עובדים פנויים.`
  const shown = names.slice(0, 8).join(', ')
  return `${when} ${names.length === 1 ? 'פנוי אחד' : `${names.length} פנויים`}: ${shown}${names.length > 8 ? ` ועוד ${names.length - 8}` : ''}.`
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

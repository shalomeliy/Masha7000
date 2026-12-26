import { tx } from '../i18n'
import { isRealDate } from './dates'
import type { EquipmentItem } from '../types/models'

// "ציוד" (the user's request, 2026-12-19): the department's gear, by type, with model, last inspection
// date, quantity, condition and where it is. Pure rules, no I/O. Its own Drive file (equipment.json).

export const EQUIPMENT_TYPES = ['harness', 'helmet', 'rope', 'connector', 'fallArrest', 'access', 'descent', 'tools', 'rescue', 'ppe'] as const
export type EquipmentType = (typeof EQUIPMENT_TYPES)[number]
export const CONDITIONS = ['good', 'check', 'out'] as const
export type Condition = (typeof CONDITIONS)[number]

export const typeName = (t: string): string =>
  ({
    harness: tx('ריתמות'),
    helmet: tx('קסדות'),
    rope: tx('חבלים'),
    connector: tx('קרבינרים וחיבורים'),
    fallArrest: tx('מערכות עצירת נפילה'),
    access: tx('סולמות וגישה'),
    descent: tx('ציוד ירידה ועלייה'),
    tools: tx('כלי עבודה ידניים'),
    rescue: tx('חילוץ ועזרה ראשונה'),
    ppe: tx('ביגוד והגנה אישית'),
  })[t as EquipmentType] ?? t

export const conditionName = (c: string): string => ({ good: tx('תקין'), check: tx('דורש בדיקה'), out: tx('מושבת') })[c as Condition] ?? c

/** An inspection older than this is late (EN 365 asks for at least one a year for fall-protection gear). */
export const INSPECTION_MONTHS = 12

/** The last inspection is missing or older than a year before `today`. */
export function inspectionLate(e: Pick<EquipmentItem, 'lastCheck'>, today: string): boolean {
  if (!e.lastCheck) return true
  const [y, m, d] = today.split('-').map(Number)
  const limit = new Date(Date.UTC(y, m - 1 - INSPECTION_MONTHS, d)).toISOString().slice(0, 10)
  return e.lastCheck < limit
}

/** "2026-12-19" -> "19.12.2026" */
export const dateText = (iso: string) => (iso ? iso.split('-').reverse().join('.') : '')

export const blankItem = (id: string): EquipmentItem => ({ id, name: '', type: 'harness', model: '', lastCheck: '', quantity: 1, condition: 'good', location: '' })

/** Fills what an older or foreign file may lack, so the screen can rely on every field. */
export function normalizeEquipment(raw: Partial<EquipmentItem> & { id: string }): EquipmentItem {
  const q = Math.floor(Number(raw.quantity))
  return {
    ...raw,
    id: raw.id,
    name: String(raw.name ?? ''),
    type: raw.type ?? 'tools',
    model: String(raw.model ?? ''),
    lastCheck: typeof raw.lastCheck === 'string' ? raw.lastCheck : '',
    quantity: Number.isFinite(q) && q >= 0 ? q : 1,
    condition: raw.condition ?? 'good',
    location: String(raw.location ?? ''),
  }
}

export const cleanItem = (e: EquipmentItem): EquipmentItem => ({ ...e, name: e.name.trim(), model: e.model.trim(), location: e.location.trim() })

/** What is missing or wrong, or null. */
export function itemError(e: EquipmentItem): string | null {
  if (!e.name) return tx('צריך למלא שם לכלי')
  if (!Number.isInteger(e.quantity) || e.quantity < 1) return tx('הכמות חייבת להיות מספר שלם, אחד או יותר')
  if (e.lastCheck && !isRealDate(e.lastCheck)) return tx('תאריך הביקורת לא תקין')
  return null
}

/** Search text and type filter ('' = all types); by type, then name. */
export function filterItems(list: EquipmentItem[], query: string, type: string): EquipmentItem[] {
  const q = query.trim().toLocaleLowerCase()
  const order = (t: string) => EQUIPMENT_TYPES.indexOf(t as EquipmentType)
  return list
    .filter((e) => (!type || e.type === type) && (!q || [e.name, e.model, e.location, typeName(e.type)].some((x) => x.toLocaleLowerCase().includes(q))))
    .sort((a, b) => order(a.type) - order(b.type) || a.name.localeCompare(b.name, 'he'))
}

// ---- Example gear, added only when the manager presses the button and confirms (user's request, 2026-12-19) ----
// Every example has an id that starts with SAMPLE_PREFIX, so "delete the examples" removes exactly those and
// nothing the manager added. They are data, like vehicle makes: written as they are, not translated.

export const SAMPLE_PREFIX = 'sample-eq-'
export const isSample = (e: Pick<EquipmentItem, 'id'>) => e.id.startsWith(SAMPLE_PREFIX)
export const hasSamples = (list: EquipmentItem[]) => list.some(isSample)
export const withoutSamples = (list: EquipmentItem[]) => list.filter((e) => !isSample(e))

const STORE = 'מחסן ראשי'
const CABINET = 'ארון בטיחות'
const TRUCK = 'רכב ציוד'
// type, name, model, quantity, months since the last inspection (null = never), condition, location
const SAMPLES: [EquipmentType, string, string, number, number | null, Condition, string][] = [
  ['harness', 'ריתמת גוף מלאה לעבודה בגובה', 'Petzl Newton', 6, 3, 'good', STORE],
  ['harness', 'ריתמה עם חגורת מיקום לתרנים', 'Petzl Avao Bod Fast', 4, 5, 'good', STORE],
  ['harness', 'ריתמת גוף מלאה', 'Climbing Technology Ascent', 2, 14, 'check', CABINET],
  ['helmet', 'קסדת עבודה בגובה', 'Petzl Vertex Vent', 8, 2, 'good', STORE],
  ['helmet', 'קסדה עם מגן פנים', 'Petzl Alveo Best', 3, 8, 'good', TRUCK],
  ['rope', 'חבל סטטי 11 מ"מ, 50 מטר', 'Beal Industrie 11', 3, 6, 'good', STORE],
  ['rope', 'חבל עזר 8 מ"מ, 30 מטר', 'Tendon Static 8', 4, 10, 'good', TRUCK],
  ['connector', 'קרבינר פלדה עם נעילה אוטומטית', 'Petzl William Triact-Lock', 24, 4, 'good', CABINET],
  ['connector', 'קרבינר אלומיניום עם בורג', 'Petzl Attache', 12, 13, 'check', CABINET],
  ['connector', 'רצועת עיגון 120 ס"מ', 'Petzl Jane', 10, 7, 'good', TRUCK],
  ['fallArrest', 'מערכת עצירת נפילה עם בולם אנרגיה', 'Petzl Absorbica-Y', 8, 3, 'good', STORE],
  ['fallArrest', 'עוצר נפילה נייד לחבל', 'Petzl ASAP Lock', 4, 5, 'good', STORE],
  ['fallArrest', 'עוצר נפילה למסילת תורן', 'MSA V-Gard Rail', 2, null, 'out', CABINET],
  ['access', 'סולם הרכבה אלומיניום 6 מטר', 'Zarges Skymaster', 2, 9, 'good', TRUCK],
  ['descent', 'מכשיר ירידה', 'Petzl I\'D S', 3, 6, 'good', STORE],
  ['descent', 'מעלה חבל ידני', 'Petzl Ascension', 4, 15, 'check', CABINET],
  ['tools', 'ערכת מפתחות מתכווננים לעבודה בגובה', 'Hazet 12-Piece', 4, 11, 'good', TRUCK],
  ['rescue', 'ערכת חילוץ מגובה', 'Petzl Rescue Kit', 2, 4, 'good', STORE],
  ['rescue', 'תיק עזרה ראשונה', 'Cederroth First Aid 500', 3, 2, 'good', TRUCK],
  ['ppe', 'כפפות עבודה לגובה', 'Mechanix M-Pact', 16, 1, 'good', STORE],
]
export const SAMPLE_COUNT = SAMPLES.length

/** The example gear; the inspection dates count back from `today`. */
export function sampleItems(today: string, rand: () => number = Math.random): EquipmentItem[] {
  const [y, m, d] = today.split('-').map(Number)
  const salt = Math.floor(rand() * 1e9).toString(36)
  return SAMPLES.map(([type, name, model, quantity, months, condition, location], i) => ({
    id: `${SAMPLE_PREFIX}${i + 1}-${salt}`,
    type,
    name,
    model,
    quantity,
    condition,
    location,
    lastCheck: months === null ? '' : new Date(Date.UTC(y, m - 1 - months, Math.min(d, 28))).toISOString().slice(0, 10),
  }))
}

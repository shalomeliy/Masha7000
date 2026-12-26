import type { AppData } from '../assistant'
import { inspectionLate, typeName } from '../equipment'
import type { Local } from './types'

// Spelling with or without the yod/vav ("רתמות" = "ריתמות") must find the same gear.
// Speech recognition also hears "רתמות" as "רקמות" (owner, 2026-12-19), so those match too.
const plain = (x: string) => x.replace(/[יו]/g, '').replace(/רקמ/g, 'רתמ')
const names = (xs: string[]) => (xs.length > 4 ? `${xs.slice(0, 4).join(', ')} ועוד ${xs.length - 4}` : xs.join(', '))

/** "כמה ריתמות יש", "מה מושבת", "מה לא נבדק השנה": the gear, said from the data, free (owner, 2026-12-19). */
export function equipmentAnswer(s: string, d: AppData, today: string): Local {
  const list = d.equipment ?? []
  if (!/^(?:כמה .+ יש(?: לנו| לי| אצלנו)?|מה (?:מושבת|דורש בדיקה|לא נבדק(?: השנה| בשנה האחרונה)?)|איזה ציוד (?:מושבת|דורש בדיקה|לא נבדק(?: השנה)?|באיחור))$/.test(s)) return null
  if (!list.length) return { kind: 'say', text: 'עוד אין ציוד ברשימה.' }
  const out = /מושבת/.test(s)
  const check = /דורש בדיקה/.test(s)
  if (out || check || /לא נבדק|באיחור/.test(s)) {
    const hit = list.filter((e) => (out ? e.condition === 'out' : check ? e.condition === 'check' : inspectionLate(e, today)))
    const what = out ? 'מושבת' : check ? 'דורש בדיקה' : 'עם ביקורת באיחור'
    return { kind: 'say', text: hit.length ? `${hit.length} פריטים ${what}: ${names(hit.map((e) => e.name))}.` : `אין ציוד ${what}.` }
  }
  const q = /^כמה (.+?) יש/.exec(s)![1].replace(/^ה/, '')
  const stem = plain(q.length > 3 ? q.replace(/(?:ות|ים|ה)$/, '') : q)
  const hit = list.filter((e) => [e.name, e.model, typeName(e.type)].some((x) => plain(x).includes(stem)))
  if (!hit.length) return { kind: 'say', text: `לא מצאתי ציוד בשם ${q}.` }
  return { kind: 'say', text: `יש ${hit.reduce((n, e) => n + e.quantity, 0)} ${q}: ${names(hit.map((e) => `${e.quantity} ${e.name}`))}.` }
}

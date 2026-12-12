import { type AppData, isYes } from '../assistant'
import { closeName, nameDistance } from '../nameMatch'
import type { Vehicle } from '../../types/models'
import { answerCar, plateDigits } from '../vehicleRef'
import { FILLER, words, bare, clean } from './words'
import type { Learned, Local, PendingWho, PendingCar } from './types'
import { carFix } from './carEdits'
import { handleFree } from './handle'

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

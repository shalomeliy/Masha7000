import type { AppData, Proposal } from '../assistant'
import type { Vehicle } from '../../types/models'
import { pickCar, type CarRef } from '../vehicleRef'
import type { Local } from './types'

type CarAnswer = { vehicle: Vehicle; note: string } | Local
export const isCar = (a: CarAnswer): a is { vehicle: Vehicle; note: string } => Boolean(a && 'vehicle' in a)

/** The vehicle said: one (with a correction when its make or model was said wrong), a question, or "לא מצאתי". */
export function carAnswer(text: string, ref: CarRef, d: AppData, base?: Proposal): CarAnswer {
  const pick = pickCar(ref, d.vehicles ?? [])
  if (pick.kind === 'none') return { kind: 'say', text: pick.text }
  if (pick.kind === 'many') return { kind: 'whichCar', question: pick.question, pending: { text, at: ref.at, n: ref.n, ids: pick.vehicles.map((v) => v.id), ...(base ? { base } : {}) } }
  return { vehicle: pick.vehicle, note: pick.note }
}

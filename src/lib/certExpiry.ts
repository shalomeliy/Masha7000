import { tx } from '../i18n'
import { fullName, neededCerts } from './catalog'
import { featureRules } from './featureRules'
import { addDays, showDate } from './shifts'
import type { Certification, ShiftDefinition, ShiftRecord, Worker } from '../types/models'

// The date a worker's certification is valid until (the manager's request, 2026-11-09). The manager
// types it in the worker's form; none = it does not expire. From EXPIRY_WARN_DAYS before that day the
// certification shows orange with its date; after it, red. "שבץ" does not count a certification that
// has expired by the day of the job; the manager may still put the worker in by hand, and is warned
// (expiredOnJob) every time such a job is saved or moved. A warning only, never a block.

export const EXPIRY_WARN_DAYS = 30

export type ExpiryState = 'soon' | 'expired'

/** The worker with `certId` valid until `date` (YYYY-MM-DD); empty = no expiry. */
export function setCertExpiry(w: Worker, certId: string, date: string): Worker {
  const { [certId]: _, ...rest } = w.certExpiry ?? {}
  const dates = date ? { ...rest, [certId]: date } : rest
  const { certExpiry: _old, ...base } = w
  return Object.keys(dates).length ? { ...base, certExpiry: dates } : base
}

/** The worker without the expiry dates of certifications they no longer hold. */
export function keepHeldExpiry(w: Worker): Worker {
  if (!w.certExpiry) return w
  const kept = Object.fromEntries(Object.entries(w.certExpiry).filter(([id]) => w.certificationIds.includes(id)))
  const { certExpiry: _, ...base } = w
  return Object.keys(kept).length ? { ...base, certExpiry: kept } : base
}

/** Expired: valid until a day before `today`. Soon: it ends within EXPIRY_WARN_DAYS. Otherwise null. */
export function expiryState(w: Pick<Worker, 'certExpiry'>, certId: string, today: string): ExpiryState | null {
  const until = w.certExpiry?.[certId]
  if (!until) return null
  if (until < today) return 'expired'
  return until <= addDays(today, EXPIRY_WARN_DAYS) ? 'soon' : null
}

/** "פג תוקף ב-1.12.2026" or "התוקף נגמר ב-1.12.2026", or null when the certification is fine. */
export function expiryNote(w: Pick<Worker, 'certExpiry'>, certId: string, today: string): string | null {
  const state = expiryState(w, certId, today)
  if (!state) return null
  const until = w.certExpiry![certId]
  const v = `${showDate(until)}.${until.slice(0, 4)}`
  return state === 'expired' ? tx('פג תוקף ב-{v}', { v }) : tx('התוקף נגמר ב-{v}', { v })
}

/** Days from `today` to the last valid day (0 = ends today, negative = expired), or null with no expiry date. */
export function daysLeft(w: Pick<Worker, 'certExpiry'>, certId: string, today: string): number | null {
  const until = w.certExpiry?.[certId]
  if (!until) return null
  return Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

/** "עוד 21 ימים", "עוד יום", "נגמר היום", "פג תוקף"; null with no expiry date. */
export function daysLeftText(w: Pick<Worker, 'certExpiry'>, certId: string, today: string): string | null {
  const n = daysLeft(w, certId, today)
  if (n === null) return null
  if (n < 0) return tx('פג תוקף')
  if (n === 0) return tx('נגמר היום')
  return n === 1 ? tx('עוד יום') : tx('עוד {n} ימים', { n })
}

/** How many of `certIds` the worker holds that end soon and that already expired. */
export function expiryCounts(w: Worker, certIds: string[], today: string): { soon: number; expired: number } {
  const held = certIds.filter((id) => w.certificationIds.includes(id))
  const states = held.map((id) => expiryState(w, id, today))
  return { soon: states.filter((s) => s === 'soon').length, expired: states.filter((s) => s === 'expired').length }
}

/** The worker as "שבץ" sees them on `date`: without the certifications expired by then. */
export function validOn(w: Worker, date: string): Worker {
  if (!w.certExpiry) return w
  const ids = w.certificationIds.filter((id) => expiryState(w, id, date) !== 'expired')
  return ids.length === w.certificationIds.length ? w : { ...w, certificationIds: ids }
}

export interface ExpiredCert {
  worker: Worker
  certId: string
  certName: string
  until: string
}

/**
 * The crew members holding a certification the job asks for (its template's and its places') that is
 * expired on the job's date; the last valid day itself is fine, and no date never expires. Empty while
 * the team turned "תוקף הסמכות" or certifications off.
 */
export function expiredOnJob(
  job: Pick<ShiftRecord, 'date' | 'crew' | 'staffing' | 'shiftDefinitionId'>,
  workers: Worker[],
  certs: Certification[],
  defs: ShiftDefinition[],
): ExpiredCert[] {
  if (!featureRules.certs || !featureRules.certExpiry || !job.date) return []
  const def = defs.find((d) => d.id === job.shiftDefinitionId)
  const required = new Set([...(def?.requiredCertificationIds ?? []), ...(job.staffing ?? []).flatMap(neededCerts)])
  const needed = certs.filter((c) => required.has(c.id))
  return job.crew.flatMap(({ workerId }) => {
    const worker = workers.find((w) => w.id === workerId)
    if (!worker) return []
    return needed
      .filter((c) => worker.certificationIds.includes(c.id) && expiryState(worker, c.id, job.date) === 'expired')
      .map((c) => ({ worker, certId: c.id, certName: c.name, until: worker.certExpiry![c.id] }))
  })
}

/** "הסמכת טיפוס פגה ב-1.12", the line by the worker. */
export const expiredNote = (e: ExpiredCert) => tx('הסמכת {cert} פגה ב-{date}', { cert: e.certName, date: showDate(e.until) })

/** "דני כהן: הסמכת טיפוס פגה ב-1.12", for a list. */
export const expiredLine = (e: ExpiredCert) => `${fullName(e.worker)}: ${expiredNote(e)}`

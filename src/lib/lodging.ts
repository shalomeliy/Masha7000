// Where a "לינה" crew sleeps and whether the manager confirmed it (docs/specs/worker-screens.md, stage 0).
// Only a job whose type has `thenJob` carries it. Absent = no place yet and not confirmed, so older jobs are unchanged.

import { tx } from '../i18n'
import type { ShiftRecord } from '../types/models'

export type Lodging = NonNullable<ShiftRecord['lodging']>

export const lodgingOf = (r: Pick<ShiftRecord, 'lodging'>): Lodging => ({ place: r.lodging?.place.trim() ?? '', approved: r.lodging?.approved === true })

/** "Hotel Dan, אושרה" / "עדיין לא אושרה" for the card, the workers' message and the calendar event. */
export function lodgingText(r: Pick<ShiftRecord, 'lodging'>): string {
  const l = lodgingOf(r)
  const state = l.approved ? tx('אושרה') : tx('עדיין לא אושרה')
  return l.place ? `${l.place}, ${state}` : state
}

/** What is open in a lodging job, as short phrases for the daily report: no place, or not confirmed yet. */
export function lodgingProblems(r: Pick<ShiftRecord, 'lodging'>): string[] {
  const l = lodgingOf(r)
  return [...(l.place ? [] : [tx('אין מקום לינה')]), ...(l.approved ? [] : [tx('הלינה עוד לא אושרה')])]
}

/** What is saved: nothing when it is empty, so a job that never used it stays as it was. */
export function cleanLodging(l: Lodging | undefined): Lodging | undefined {
  const place = l?.place.trim().replace(/\s+/g, ' ') ?? ''
  return place || l?.approved ? { place, approved: l?.approved === true } : undefined
}

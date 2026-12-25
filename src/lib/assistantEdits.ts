// The voice assistant's changes to what already exists: edit, move or schedule a job, set its crew,
// close or delete it, update a worker, add a constraint. Pure, by the same rules the screens use
// (moveShift, crewSwaps, applyClosure, pendingAfterShiftSave, busyCrew). Run once on a copy to find
// problems to send back to the model, and once for real after the manager says yes.

import { crewSwaps } from './archive'
import { fullName, isActive, MAX_STAFF, MAX_STARS, newId, upsert } from './catalog'
import { constraintError, constraintText, normalizeConstraint } from './constraints'
import { isRealDate } from './dates'
import { applyClosure, blankShift, moveShift, pendingAfterShiftSave } from './shifts'
import { endAbsence } from './workerState'
import type { AbsenceKind, Constraint, PendingJob, StaffSlot, Worker, WorkerStatus } from '../types/models'
import type { AppData } from './assistant'
import { tx } from '../i18n'
import { asTaskList, oneLine } from './taskList'
import { carText } from './vehicleRef'
import { cleanLodging, lodgingOf, lodgingText } from './lodging'
import { pickVehicle } from './vehicles'

export interface StaffLine {
  count: number
  certificationIds: string[]
}

export interface EditJob {
  id: string // a job in the calendar, or a waiting one
  date: string // '' = unchanged; for a waiting job: put it in the calendar on this date
  shiftKindId: string // '' = unchanged
  location: string // '' = unchanged
  jobDescription: string // '' = unchanged
  staffing: StaffLine[] // [] = unchanged
  autoAssign: boolean
  vehicleId?: string // '' = unchanged, 'none' = no vehicle
  lodgingPlace?: string // "לינה" jobs in the calendar: '' = unchanged, 'none' = clear the place
  lodgingApproved?: string // 'yes' = confirmed, 'no' = not confirmed yet, '' = unchanged
}

export interface Edits {
  editJobs: EditJob[]
  setCrews: { shiftId: string; crew: { workerId: string }[] }[]
  closeJobs: { shiftId: string; outcome: 'done' | 'partial' | 'postponed' | 'cancelled'; note: string; reasonIds?: string[] }[] // reasonIds: postpone reasons
  deleteJobIds: string[]
  editWorkers: {
    workerId: string
    mobilePhone: string // '' = unchanged
    addCertificationIds: string[]
    removeCertificationIds: string[]
    departmentId?: string // id from the departments list; 'none' = no department; '' = unchanged
    // The worker card's other fields (owner, 2026-11-28: "Shali must know every field"). '' / [] = unchanged.
    firstName?: string
    lastName?: string
    notes?: string // the whole notes after the change; 'none' = no notes
    birthDate?: string // YYYY-MM-DD
    address?: string
    emergencyPhone?: string
    emergencyName?: string
    idNumber?: string // ת.ז, written only: never sent to the model (owner, 2026-11-28)
    personalNumber?: string // מספר אישי, the same
    certExpiry?: { certificationId: string; until: string }[] // until '' = no expiry
    certStars?: { certificationId: string; stars: number }[] // 1-5
    removeConstraintIds?: string[] // ids from the worker's `cannot`
    status: '' | 'active' | 'sick' | 'inactive' // '' = unchanged
    sickUntil: string // YYYY-MM-DD, with 'sick'
  }[]
  addConstraints: { workerId: string; from: string; to: string; nightsOnly: boolean; note: string; kind?: AbsenceKind | '' }[] // kind: חופש, לימודים...
}

/** `base` with these keys set; a '' value takes the key out ("ללא תוקף"). Undefined when nothing is left. */
function withKeys<T extends string | number>(base: Record<string, T> | undefined, pairs: [string, T][]): Record<string, T> | undefined {
  const out: Record<string, T> = { ...(base ?? {}) }
  for (const [k, v] of pairs) {
    if (v === '') delete out[k]
    else out[k] = v
  }
  return Object.keys(out).length ? out : undefined
}

export const NO_EDITS: Edits = { editJobs: [], setCrews: [], closeJobs: [], deleteJobIds: [], editWorkers: [], addConstraints: [] }

export const editCount = (e: Edits) =>
  e.editJobs.length + e.setCrews.length + e.closeJobs.length + e.deleteJobIds.length + e.editWorkers.length + e.addConstraints.length

/** One place per person, like a new job's staffing. */
export const linesToSlots = (lines: StaffLine[]): StaffSlot[] =>
  lines
    .flatMap((s) => Array.from({ length: Math.max(1, Math.round(s.count)) }, (): StaffSlot => (s.certificationIds.length ? { certificationIds: s.certificationIds } : {})))
    .slice(0, MAX_STAFF)

export interface EditResult {
  errors: string[] // Hebrew, for the model to fix (or to ask the manager)
  warnings: string[] // Hebrew, said after saving
  report: string[]
  toAssign: string[] // shift ids to fill automatically
  touched: string[] // shift ids whose crew or date changed: checked for workers in two jobs at once
}

const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id)

/** Applies `e` to `d` in place (d is the caller's copy). */
export function applyEdits(e: Edits, d: AppData, at: string, changed: Set<keyof AppData>): EditResult {
  const errors: string[] = []
  const warnings: string[] = []
  const report: string[] = []
  const toAssign: string[] = []
  const touched = new Set<string>()
  const where = (r: { location: string; jobDescription: string }) => r.location || oneLine(r.jobDescription) || 'העבודה'
  const lineErrors = (lines: StaffLine[], n: string) => {
    for (const s of lines) {
      for (const c of s.certificationIds) if (!has(d.certifications, c)) errors.push(`${n}: אין הסמכה עם id "${c}"`)
    }
  }

  // Workers first: a job may need the certification just given.
  for (const w of e.editWorkers) {
    const worker = d.workers.find((x) => x.id === w.workerId)
    if (!worker) {
      errors.push(`אין עובד עם id "${w.workerId}"`)
      continue
    }
    for (const c of [...w.addCertificationIds, ...w.removeCertificationIds]) if (!has(d.certifications, c)) errors.push(`${worker.firstName}: אין הסמכה עם id "${c}"`)
    const dept = w.departmentId ?? ''
    if (dept && dept !== 'none' && !has(d.departments, dept)) errors.push(`${worker.firstName}: אין מחלקה עם id "${dept}"`)
    const expiry = w.certExpiry ?? []
    const stars = w.certStars ?? []
    const dropIds = w.removeConstraintIds ?? []
    for (const c of [...expiry, ...stars]) if (!has(d.certifications, c.certificationId)) errors.push(`${worker.firstName}: אין הסמכה עם id "${c.certificationId}"`)
    for (const c of expiry) if (c.until && !isRealDate(c.until)) errors.push(`${worker.firstName}: תאריך תוקף לא תקין "${c.until}"`)
    for (const c of stars) if (c.stars < 1 || c.stars > MAX_STARS) errors.push(`${worker.firstName}: כוכבים הם 1 עד ${MAX_STARS}`)
    if (w.idNumber && w.idNumber.replace(/\D/g, '').length !== 9) errors.push(`${worker.firstName}: תעודת זהות היא 9 ספרות`)
    if (w.birthDate && !isRealDate(w.birthDate)) errors.push(`${worker.firstName}: תאריך לידה לא תקין "${w.birthDate}"`)
    for (const id of dropIds) if (!worker.constraints.some((c) => c.id === id)) errors.push(`${worker.firstName}: אין אילוץ עם id "${id}"`)
    if (w.status === 'sick' && !isRealDate(w.sickUntil)) errors.push(`${worker.firstName}: חולה עד איזה תאריך?`)
    const status: WorkerStatus | undefined = w.status === '' ? worker.status : w.status === 'active' ? undefined : w.status
    const next: Worker = {
      ...worker,
      mobilePhone: w.mobilePhone ? w.mobilePhone.replace(/[^\d+]/g, '') : worker.mobilePhone,
      certificationIds: [...new Set([...worker.certificationIds.filter((c) => !w.removeCertificationIds.includes(c)), ...w.addCertificationIds])],
      departmentId: dept === 'none' ? undefined : dept || worker.departmentId,
      firstName: w.firstName?.trim() || worker.firstName,
      lastName: w.lastName?.trim() || worker.lastName,
      notes: w.notes === 'none' ? undefined : w.notes?.trim() || worker.notes,
      birthDate: w.birthDate || worker.birthDate,
      address: w.address?.trim() || worker.address,
      emergencyPhone1: w.emergencyPhone ? w.emergencyPhone.replace(/[^\d+]/g, '') : worker.emergencyPhone1,
      emergencyName: w.emergencyName?.trim() || worker.emergencyName,
      idNumber: w.idNumber ? w.idNumber.replace(/\D/g, '') : worker.idNumber,
      personalNumber: w.personalNumber?.trim() || worker.personalNumber,
      certExpiry: expiry.length ? withKeys(worker.certExpiry, expiry.map((c) => [c.certificationId, c.until])) : worker.certExpiry,
      certRatings: stars.length ? withKeys(worker.certRatings, stars.map((c) => [c.certificationId, c.stars])) : worker.certRatings,
      status,
      sickUntil: status === 'sick' ? w.sickUntil || worker.sickUntil : undefined,
      // "חזר לעבוד" also ends a vacation or the like going on today.
      constraints: (w.status === 'active' ? endAbsence(worker.constraints, at.slice(0, 10)) : worker.constraints).filter((c) => !dropIds.includes(c.id)),
    }
    d.workers = upsert(d.workers, next)
    changed.add('workers')
    report.push(tx('עדכנתי את {firstName}', { firstName: worker.firstName }))
  }

  for (const c of e.addConstraints) {
    const worker = d.workers.find((x) => x.id === c.workerId)
    if (!worker) {
      errors.push(`אין עובד עם id "${c.workerId}"`)
      continue
    }
    // Normalized now, not only on the next load: a day with the note "מחלה" ("חולה ביום שלישי") is sickness.
    const constraint: Constraint = normalizeConstraint({
      id: newId(),
      when: 'dates',
      from: c.from,
      to: c.to || c.from,
      ...(c.kind ? { kind: c.kind } : c.nightsOnly ? { nightsOnly: true } : {}),
      ...(c.note.trim() ? { note: c.note.trim() } : {}),
    })
    const err = constraintError(constraint)
    if (err) {
      errors.push(`אילוץ של ${worker.firstName}: ${err}`)
      continue
    }
    d.workers = upsert(d.workers, { ...worker, constraints: [...worker.constraints, constraint] })
    changed.add('workers')
    report.push(constraint.kind ? tx('רשמתי ש{firstName} {v}', { firstName: worker.firstName, v: constraintText(constraint) }) : tx('רשמתי אילוץ ל{firstName}', { firstName: worker.firstName }))
  }

  e.editJobs.forEach((j, i) => {
    const n = `עריכה ${i + 1}`
    if (j.date && !isRealDate(j.date)) errors.push(`${n}: תאריך לא תקין "${j.date}"`)
    if (j.shiftKindId && !has(d.shiftDefinitions, j.shiftKindId)) errors.push(`${n}: אין תבנית עבודה עם id "${j.shiftKindId}"`)
    lineErrors(j.staffing, n)
    const carId = j.vehicleId && j.vehicleId !== 'none' ? j.vehicleId : ''
    const car = carId ? d.vehicles.find((v) => v.id === carId) : undefined
    if (carId && !car) errors.push(`${n}: אין רכב עם id "${carId}"`)
    // Only the vehicle changes: the report says that alone ("הוספתי לעבודה בערד את רכב 678, ...").
    const lodgingSet = Boolean(j.lodgingPlace?.trim()) || Boolean(j.lodgingApproved)
    if (j.lodgingApproved && j.lodgingApproved !== 'yes' && j.lodgingApproved !== 'no') errors.push(`${n}: lodgingApproved חייב להיות yes או no`)
    const plain = !j.date && !j.shiftKindId && !j.location.trim() && !j.jobDescription.trim() && !j.staffing.length && !j.autoAssign
    const onlyCar = Boolean(j.vehicleId) && !lodgingSet && plain
    const onlyLodging = lodgingSet && !j.vehicleId && plain
    const carReport = (r: { location: string; jobDescription: string }) => {
      if (car) report.push(tx('הוספתי לעבודה ב{where} את רכב {car}', { where: where(r), car: carText(car) }))
      else if (j.vehicleId === 'none') report.push(tx('הורדתי את הרכב מהעבודה ב{where}', { where: where(r) }))
    }
    const fields = <T extends { location: string; jobDescription: string; staffing: StaffSlot[]; shiftDefinitionId?: string; workKindIds?: string[] }>(r: T): T => ({
      ...r,
      ...(j.location.trim() ? { location: j.location.trim() } : {}),
      ...(j.jobDescription.trim() ? { jobDescription: asTaskList(j.jobDescription) } : {}),
      ...(j.shiftKindId ? { shiftDefinitionId: j.shiftKindId } : {}),
      ...(j.staffing.length ? { staffing: linesToSlots(j.staffing), workKindIds: undefined } : {}),
      ...(j.vehicleId === 'none' ? { vehicleId: undefined, vehicleModel: undefined } : car ? pickVehicle(car.id, d.vehicles) : {}),
    })
    const shift = d.shifts.find((s) => s.id === j.id)
    const job = d.pendingJobs.find((p) => p.id === j.id)
    if (shift) {
      let next = fields(shift)
      if (j.date && j.date !== shift.date) next = moveShift(next, j.date)
      if (!d.shiftDefinitions.find((s) => s.id === next.shiftDefinitionId)?.thenJob) {
        next = { ...next, nextJob: undefined, lodging: undefined }
        if (lodgingSet) errors.push(`${n}: לינה רק בעבודה מתבנית עם hasNextJob`)
      } else if (lodgingSet) {
        const now = lodgingOf(next)
        const place = j.lodgingPlace?.trim() === 'none' ? '' : j.lodgingPlace?.trim() ? j.lodgingPlace.trim() : now.place
        next = { ...next, lodging: cleanLodging({ place, approved: j.lodgingApproved ? j.lodgingApproved === 'yes' : now.approved }) }
        report.push(tx('עדכנתי את הלינה בעבודה ב{where}: {v}', { where: where(next), v: lodgingText(next) }))
      }
      d.shifts = upsert(d.shifts, next)
      d.pendingJobs = pendingAfterShiftSave(d.pendingJobs, next)
      changed.add('shifts').add('pendingJobs')
      touched.add(next.id)
      if (j.autoAssign) toAssign.push(next.id)
      if (!onlyCar && !onlyLodging) report.push(j.date && j.date !== shift.date ? tx('הזזתי את העבודה ב{v}', { v: where(next) }) : tx('עדכנתי את העבודה ב{v}', { v: where(next) }))
      carReport(next)
    } else if (job) {
      if (lodgingSet) errors.push(`${n}: אפשר לשנות לינה רק בעבודה שכבר ביומן`)
      const edited: PendingJob = fields(job)
      if (j.date) {
        const created = fields(blankShift(j.date, edited))
        d.shifts = [...d.shifts, created]
        d.pendingJobs = pendingAfterShiftSave(upsert(d.pendingJobs, edited), created)
        changed.add('shifts').add('pendingJobs')
        if (j.autoAssign) toAssign.push(created.id)
        report.push(tx('שיבצתי ליומן את העבודה ב{v}', { v: where(created) }))
      } else {
        d.pendingJobs = upsert(d.pendingJobs, edited)
        changed.add('pendingJobs')
        if (j.autoAssign) errors.push(`${n}: אפשר לשבץ עובדים רק לעבודה עם תאריך`)
        if (!onlyCar) report.push(tx('עדכנתי את העבודה הממתינה ב{v}', { v: where(edited) }))
      }
      carReport(edited)
    } else errors.push(`${n}: אין עבודה עם id "${j.id}"`)
  })

  for (const c of e.setCrews) {
    const shift = d.shifts.find((s) => s.id === c.shiftId)
    if (!shift) {
      errors.push(`אין עבודה ביומן עם id "${c.shiftId}"`)
      continue
    }
    const ok = c.crew.map((m) => {
      const w = d.workers.find((x) => x.id === m.workerId)
      if (!w) errors.push(`אין עובד עם id "${m.workerId}"`)
      else if (!isActive(w)) errors.push(`${fullName(w)} לא פעיל`)
      else return true
      return false
    }).every(Boolean)
    if (!ok) continue
    const crew = c.crew.filter((m, i) => c.crew.findIndex((x) => x.workerId === m.workerId) === i)
    const swaps = crewSwaps(shift.crew, crew, at)
    d.shifts = upsert(d.shifts, { ...shift, crew, ...(swaps.length ? { swaps: [...(shift.swaps ?? []), ...swaps] } : {}) })
    changed.add('shifts')
    touched.add(shift.id)
    report.push(crew.length ? tx('ב{v} שמתי את {v2}', { v: where(shift), v2: crew.map((m) => d.workers.find((w) => w.id === m.workerId)?.firstName).join(', ') }) : tx('ב{v} הורדתי את כל העובדים', { v: where(shift) }))
  }

  // A worker in two jobs at once, or sick or away on the job's days, is handled by the caller
  // (applyProposal: the manager is asked and confirms).

  for (const c of e.closeJobs) {
    const shift = d.shifts.find((s) => s.id === c.shiftId)
    if (!shift) {
      errors.push(`אין עבודה ביומן עם id "${c.shiftId}"`)
      continue
    }
    const out = applyClosure(d.shifts, d.pendingJobs, shift.id, { outcome: c.outcome, reasonIds: c.outcome === 'postponed' ? (c.reasonIds ?? []).filter((id) => d.postponeReasons.some((r) => r.id === id)) : [], closedAt: at, ...(c.note.trim() ? { note: c.note.trim() } : {}) })
    d.shifts = out.records
    d.pendingJobs = out.pending
    changed.add('shifts').add('pendingJobs')
    report.push(c.outcome === 'done' ? tx('סגרתי את העבודה ב{v} כבוצעה', { v: where(shift) }) : c.outcome === 'cancelled' ? tx('סימנתי שהעבודה ב{v} בוטלה', { v: where(shift) }) : tx('סגרתי את העבודה ב{v}, והמשך שלה מחכה בלשיבוץ', { v: where(shift) }))
  }

  for (const id of e.deleteJobIds) {
    const shift = d.shifts.find((s) => s.id === id)
    const job = d.pendingJobs.find((p) => p.id === id)
    if (shift) {
      // A job scheduled into it comes back to "לשיבוץ" by itself (isWaiting).
      d.shifts = d.shifts.filter((s) => s.id !== id)
      changed.add('shifts')
      report.push(tx('מחקתי את העבודה ב{v}{v2}', { v: where(shift), v2: shift.fromJobId ? tx(', והיא חזרה לרשימת הממתינות') : '' }))
    } else if (job) {
      d.pendingJobs = d.pendingJobs.filter((p) => p.id !== id)
      changed.add('pendingJobs')
      report.push(tx('מחקתי את העבודה הממתינה ב{v}', { v: where(job) }))
    } else errors.push(`אין עבודה עם id "${id}" למחיקה`)
  }

  return { errors, warnings, report, toAssign, touched: [...touched] }
}

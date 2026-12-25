// The voice assistant, app side: the snapshot of the lists sent with each turn, and checking and
// applying a proposal the manager confirmed. Pure, so it is tested without Drive or the server.
// The server (api/_lib/assistant.ts) only proposes; every change is made here, by the same rules
// the screens use.

import { featureRules } from './featureRules'
import { certStars, endsNextDay, fullName, isActive, MAX_STAFF, MAX_STARS, nameError, newId, placeText, staffingFor, upsert } from './catalog'
import { ABSENCE_NAMES, blockingConstraints, constraintText, isOver, shiftDays } from './constraints'
import { expiredLine, expiredOnJob } from './certExpiry'
import { todayIso } from './dates'
import { autoAssign, busyCrew, busyText, pullFrom } from './planner'
import { addDays, dayName, hebrewDayName, isNightShift, isWaiting, showDate } from './shifts'
import { toggleKind } from './workKinds'
import { cleanEntry, journalError } from './journal'
import { cleanItem, CONDITIONS, EQUIPMENT_TYPES, inspectionLate, itemError, blankItem, typeName } from './equipment'
import { applyEdits, editCount, type Edits } from './assistantEdits'
import { kindOf, workerState } from './workerState'
import type {
  AssistantExample,
  AssistantNote,
  Certification,
  Constraint,
  Department,
  EquipmentItem,
  JobType,
  JournalEntry,
  PendingJob,
  Place,
  PostponeReason,
  ShiftDefinition,
  ShiftRecord,
  StaffSlot,
  Vehicle,
  WorkKind,
  Worker,
} from '../types/models'
import { tx } from '../i18n'
import { asTaskList, oneLine } from './taskList'
import { lodgingOf } from './lodging'
import { carText, last3, pickCar, readCar, saysCar } from './vehicleRef'
import { cleanVehicle, makeOf, MAKE, MODEL, modelOf, PLATE, plateOf, vehicleError } from './vehicles'

export interface AppData {
  certifications: Certification[]
  workers: Worker[]
  shiftDefinitions: ShiftDefinition[]
  shifts: ShiftRecord[]
  pendingJobs: PendingJob[]
  places: Place[]
  jobTypes: JobType[]
  workKinds: WorkKind[]
  postponeReasons: PostponeReason[]
  assistantNotes: AssistantNote[]
  departments: Department[]
  assistantExamples: AssistantExample[]
  vehicles: Vehicle[]
  journal?: JournalEntry[] // the manager's personal log ("יומן אישי")
  equipment?: EquipmentItem[] // the department's gear ("ציוד")
}

export type ListName = 'places' | 'jobTypes' | 'certifications' | 'postponeReasons' | 'departments'
export type Screen = 'calendar' | 'toSchedule' | 'workers' | 'archive' | 'settings' | 'journal' | 'vehicles' | 'equipment'
/** Screens inside Settings that Shali may open (Settings.tsx ItemId). */
export const SETTING_SCREENS = ['certifications', 'shiftDefinitions', 'workKinds', 'postponeReasons', 'places', 'jobTypes', 'departments', 'constraintWords', 'pronunciations', 'features', 'guide', 'access', 'security', 'backup', 'account', 'voice', 'nickname', 'micTest', 'feedback', 'fault', 'api'] as const
export type SettingScreen = (typeof SETTING_SCREENS)[number]

export interface ProposedJob {
  date: string // '' = to the waiting list
  shiftKindId: string
  location: string
  jobDescription: string
  staffing: { count: number; certificationIds: string[] }[]
  workKindIds: string[]
  note: string
  autoAssign: boolean
  nextJob: { location: string; jobDescription: string } // "לינה" only: the job after the night; empty otherwise
  crew: { workerId: string }[] // workers the manager named for the new job; [] = none named
  vehicleId?: string // the vehicle it goes out with ('' = none)
  startTime?: string // HH:mm, when the job starts; '' = not said (never required)
}

export type EquipmentFields = { name: string; type: string; model: string; lastCheck: string; quantity: number; condition: string; location: string }

export interface Proposal extends Edits {
  summary: string
  jobs: ProposedJob[]
  assignShiftIds: string[]
  workers: { firstName: string; lastName: string; mobilePhone: string; certificationIds: string[] }[]
  listItems: { list: ListName; name: string }[]
  // New vehicles: the card's three fields (owner, 2026-11-23: "add a vehicle, Isuzu D-Max" did nothing).
  newVehicles?: { plate: string; make: string; model: string }[]
  // Owner, 2026-11-28 ("Shali must know every screen and do every action"): a fix to a vehicle card
  // ('' = unchanged), personal log entries, new work kinds and new job templates.
  editVehicles?: { id: string; plate: string; make: string; model: string }[]
  journalEntries?: { date: string; start: string; end: string; text: string }[]
  // Owner, 2026-12-19: Shali knows the equipment screen. '' / 0 = unchanged in editEquipment.
  newEquipment?: EquipmentFields[]
  editEquipment?: (Partial<EquipmentFields> & { id: string })[]
  deleteEquipmentIds?: string[]
  newWorkKinds?: { name: string; staffing: { count: number; certificationIds: string[] }[] }[]
  newShiftKinds?: { name: string; startTime: string; endTime: string; endsNextDay: boolean }[]
  rememberNotes: string[] // things the manager asked the assistant to remember from now on
  lessons: string[] // rules the assistant learned from the manager in this conversation; saved with the yes
  forgetNoteIds: string[]
  // The manager's answer when a worker comes back in the middle of an absence: for this job only
  // (the rest stays), or the absence is cancelled from now on. Set by the app, never by the model.
  absenceReturn?: 'job' | 'all'
}

// Shifts this far back and ahead go to the assistant; enough for "מי עבד אתמול" and the coming weeks.
const PAST_DAYS = 7
const AHEAD_DAYS = 28
// The habits of the team ("who usually goes to Eilat") come from this many days back, as counts.
const HISTORY_DAYS = 56
// Days listed by name and date, so "ראשון הקרוב" or "שלישי הבא" is looked up, not computed.
const CALENDAR_DAYS = 21
// The personal log this far back.
const JOURNAL_DAYS = 14

/** The most frequent values, most first, at most `n`. */
function top(values: string[], n = 3): string[] {
  const counts = new Map<string, number>()
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'he')).slice(0, n).map(([v, c]) => (c > 1 ? `${v} (${c})` : v))
}

/** What each kind of job means, in the words the manager uses, so "כולל לינה" is never a name. */
function kindMeaning(s: ShiftDefinition): string {
  if (s.thenJob) return 'עבודת לילה ואחריה עוד עבודה לפני החזרה לבסיס. נגמרת ב-16:00 למחרת. נקראת גם "כולל לינה", "עם לינה", "לילה פלוס"'
  // A team with shifts by hours: the type's own hours ("משמרת 23:00 עד 07:00 למחרת").
  if (featureRules.hours && !s.endsNextDay) return endsNextDay(s) ? `משמרת ${s.startTime} עד ${s.endTime} למחרת` : `משמרת ${s.startTime} עד ${s.endTime} באותו יום`
  if (endsNextDay(s)) return 'יוצאים בבוקר, עובדים גם בלילה, חוזרים ב-16:00 למחרת'
  if (s.isStandby) return 'כוננות'
  return `עבודת יום, ${s.startTime} עד ${s.endTime} באותו יום`
}

const named = (items: { id: string; name: string }[]) => items.map(({ id, name }) => ({ id, name }))

/** What the assistant knows: the lists, active workers, near shifts and waiting jobs. Ids for ids only. */
// Past confirmed requests sent with each turn: the ones sharing the most words with what was just
// said, newest first on a tie. Few, to keep every turn cheap.
const EXAMPLES = 6
export const MAX_EXAMPLES = 200
const words = (t: string) => new Set(t.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1))

export function relevantExamples(all: AssistantExample[], said: string, n = EXAMPLES): AssistantExample[] {
  const mine = words(said)
  const score = (e: AssistantExample) => [...words(e.said)].filter((w) => mine.has(w)).length
  return all
    .map((e, i) => ({ e, s: score(e), i }))
    .sort((a, b) => b.s - a.s || b.i - a.i)
    .slice(0, n)
    .map((x) => x.e)
}

export function snapshot(d: AppData, now = new Date(), said = '') {
  const today = todayIso(now)
  const from = addDays(today, -PAST_DAYS)
  const to = addDays(today, AHEAD_DAYS)
  const name = (id: string, list: { id: string; name: string }[]) => list.find((x) => x.id === id)?.name ?? ''
  const workerName = (id: string) => {
    const w = d.workers.find((x) => x.id === id)
    return w ? fullName(w) : ''
  }
  const certIds = d.certifications.map((c) => c.id)
  const staffingNames = (staffing: StaffSlot[]) =>
    staffingFor(staffing, certIds).map((s) => placeText(s, d.certifications))
  const pastFrom = addDays(today, -HISTORY_DAYS)
  const past = d.shifts.filter((s) => s.date >= pastFrom && s.date <= today && s.crew.length)
  const where = (s: ShiftRecord) => s.location.trim() || s.jobDescription.trim()
  const open = (w: Worker) => w.constraints.filter((c) => !isOver(c, today))
  const carOf = (id: string) => {
    const v = d.vehicles.find((x) => x.id === id)
    return v ? carText(v) : 'רכב שנמחק'
  }
  return {
    today: `${today} (יום ${hebrewDayName(today)})`,
    days: Array.from({ length: CALENDAR_DAYS }, (_, i) => {
      const date = addDays(today, i)
      return `${date} = ${i === 0 ? 'היום, ' : i === 1 ? 'מחר, ' : ''}יום ${hebrewDayName(date)} ${showDate(date)}`
    }),
    certifications: named(d.certifications),
    departments: named(d.departments),
    shiftKinds: d.shiftDefinitions.map((s) => ({ id: s.id, name: s.name, night: endsNextDay(s), meaning: kindMeaning(s), ...(s.thenJob ? { hasNextJob: true } : {}) })),
    workKinds: d.workKinds.map((k) => ({ id: k.id, name: k.name, people: staffingNames(k.staffing) })),
    places: d.places.map((p) => p.name),
    jobTypes: d.jobTypes.map((j) => j.name),
    postponeReasons: named(d.postponeReasons),
    workers: d.workers.filter(isActive).map((w) => ({
      id: w.id,
      name: fullName(w),
      // The mobile number is NOT sent to Claude (security scan 2026-12-25, owner's decision).
      // The manager's stars (1-5) in each certification; "טיפוס (3/5)" only when below the full 5.
      certifications: w.certificationIds
        .filter((id) => name(id, d.certifications))
        .map((id) => (certStars(w, id) < MAX_STARS ? `${name(id, d.certifications)} (${certStars(w, id)}/${MAX_STARS})` : name(id, d.certifications))),
      ...(w.departmentId && name(w.departmentId, d.departments) ? { department: name(w.departmentId, d.departments) } : {}),
      ...(w.status === 'sick' ? { sickUntil: w.sickUntil ?? '' } : {}),
      ...(workerState(w, today).id !== 'fit' ? { now: workerState(w, today).label } : {}),
      ...(open(w).length ? { cannot: open(w).map((c) => ({ id: c.id, text: constraintText(c) })) } : {}),
      // Until when each certification is valid ("טיפוס עד 2027-03-01"), so "של מי פג תוקף" is answered.
      ...(Object.keys(w.certExpiry ?? {}).length
        ? { certValidUntil: Object.entries(w.certExpiry ?? {}).filter(([id, until]) => until && w.certificationIds.includes(id) && name(id, d.certifications)).map(([id, until]) => `${name(id, d.certifications)} עד ${until}`) }
        : {}),
      ...(w.notes?.trim() ? { notes: w.notes.trim().slice(0, 200) } : {}),
    })),
    // Workers marked "לא פעיל": not in `workers` (never placed), named only so "X חזר לעבוד" finds them
    // (owner, 2026-11-28).
    inactiveWorkers: d.workers.filter((w) => !isActive(w)).map((w) => ({ id: w.id, name: fullName(w) })),
    // The last 8 weeks, counted: who did how many jobs and nights, where, and with whom.
    history: {
      fromDate: pastFrom,
      workers: d.workers.filter(isActive).flatMap((w) => {
        const mine = past.filter((s) => s.crew.some((c) => c.workerId === w.id))
        if (!mine.length) return []
        return [
          {
            name: fullName(w),
            jobs: mine.length,
            nights: mine.filter((s) => isNightShift(s, d.shiftDefinitions)).length,
            last: mine.map((s) => s.date).sort().at(-1),
            places: top(mine.map(where)),
            with: top(mine.flatMap((s) => s.crew.filter((c) => c.workerId !== w.id).map((c) => workerName(c.workerId)))),
          },
        ]
      }),
      places: [...new Set(past.map(where))].filter(Boolean).map((place) => {
        const here = past.filter((s) => where(s) === place)
        return {
          place,
          jobs: here.length,
          last: here.map((s) => s.date).sort().at(-1),
          work: top(here.map((s) => s.jobDescription.trim()), 2),
          crew: top(here.flatMap((s) => s.crew.map((c) => workerName(c.workerId)))),
        }
      }),
    },
    // The manager names a vehicle by the last 3 digits of its plate ("רכב 678"), maybe with its make or model.
    vehicles: d.vehicles.map((v) => ({ id: v.id, last3: last3(v), plate: plateOf(v), make: makeOf(v), model: modelOf(v) })),
    remembered: d.assistantNotes.map((n) => ({ id: n.id, text: n.text })),
    examples: relevantExamples(d.assistantExamples, said).map((e) => ({ said: e.said, did: e.did })),
    shifts: d.shifts
      .filter((s) => s.date >= from && s.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((s) => ({
        id: s.id,
        date: `${s.date} (יום ${hebrewDayName(s.date)})`,
        kind: s.urgent ? 'דחופה' : name(s.shiftDefinitionId ?? '', d.shiftDefinitions),
        location: s.location,
        job: s.jobDescription,
        needs: staffingNames(s.staffing),
        crew: s.crew.map((c) => workerName(c.workerId)),
        ...(s.nextJob ? { then: [s.nextJob.location, s.nextJob.jobDescription].filter(Boolean).join(' - ') } : {}),
        ...(!s.urgent && d.shiftDefinitions.find((x) => x.id === s.shiftDefinitionId)?.thenJob ? { lodging: lodgingOf(s) } : {}),
        ...(s.closure ? { closed: s.closure.outcome, ...(s.closure.note ? { closedNote: s.closure.note } : {}) } : {}),
        ...(s.pinnedIds?.length ? { pinned: s.pinnedIds.map(workerName) } : {}),
        ...(s.vehicleId ? { vehicle: carOf(s.vehicleId) } : {}),
        ...(s.startTime && !s.urgent ? { startTime: s.startTime } : {}),
      })),
    waitingJobs: d.pendingJobs
      .filter((j) => isWaiting(j, d.shifts))
      .map((j) => ({
        id: j.id,
        location: j.location,
        job: j.jobDescription,
        kind: name(j.shiftDefinitionId ?? '', d.shiftDefinitions),
        needs: staffingNames(j.staffing),
        ...(j.vehicleId ? { vehicle: carOf(j.vehicleId) } : {}),
        ...(j.startTime ? { startTime: j.startTime } : {}),
        ...(j.note?.trim() ? { note: j.note.trim().slice(0, 200) } : {}),
        ...(j.reasonIds.length ? { postponedFor: j.reasonIds.map((id) => name(id, d.postponeReasons)).filter(Boolean) } : {}),
        ...(j.pinnedIds?.length ? { pinned: j.pinnedIds.map(workerName) } : {}),
      })),
    // The department's gear (ציוד screen): no personal details in it. late = the last inspection is over a year old.
    equipment: (d.equipment ?? []).map((e) => ({ id: e.id, name: e.name, type: e.type, typeName: typeName(e.type), model: e.model, lastCheck: e.lastCheck, quantity: e.quantity, condition: e.condition, location: e.location, late: inspectionLate(e, today) })),
    // The manager's personal log, the last two weeks: "כמה שעות עבדתי השבוע", "מה עשיתי ביום שלישי".
    journal: (d.journal ?? [])
      .filter((e) => e.date >= addDays(today, -JOURNAL_DAYS) && e.date <= today)
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
      .map((e) => ({ date: e.date, start: e.start, end: e.end, text: e.text.slice(0, 200) })),
  }
}

/** Hebrew problems with a proposal (unknown ids, bad dates, missing names), to send back to the assistant. */
export function proposalErrors(p: Proposal, d: AppData): string[] {
  const errors: string[] = []
  const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id)
  p.jobs.forEach((j, i) => {
    const n = `עבודה ${i + 1}`
    if (j.date && !/^\d{4}-\d{2}-\d{2}$/.test(j.date)) errors.push(`${n}: תאריך לא תקין "${j.date}"`)
    // A job with no date may be left without a kind too ("לא יודע אם יום או לילה"): it waits in לשיבוץ.
    if (j.shiftKindId && !has(d.shiftDefinitions, j.shiftKindId)) errors.push(`${n}: אין תבנית עבודה עם id "${j.shiftKindId}"`)
    if (!j.shiftKindId && j.date) errors.push(`${n}: עבודה עם תאריך צריכה תבנית (shiftKindId); בלי תבנית רק עבודה לשיבוץ, בלי תאריך`)
    if (!j.location.trim() && !j.jobDescription.trim()) errors.push(`${n}: חסרים מקום ומהות עבודה`)
    for (const s of j.staffing) {
      if (!(s.count >= 1)) errors.push(`${n}: מספר אנשים לא תקין`)
      for (const c of s.certificationIds) if (!has(d.certifications, c)) errors.push(`${n}: אין הסמכה עם id "${c}"`)
    }
    for (const k of j.workKindIds) if (!has(d.workKinds, k)) errors.push(`${n}: אין סוג עבודה עם id "${k}"`)
    if (j.autoAssign && !j.date) errors.push(`${n}: אפשר לשבץ עובדים רק לעבודה עם תאריך`)
    if (j.crew.length && !j.date) errors.push(`${n}: אפשר לשים עובדים רק בעבודה עם תאריך`)
    for (const m of j.crew) {
      const w = d.workers.find((x) => x.id === m.workerId)
      if (!w) errors.push(`${n}: אין עובד עם id "${m.workerId}"`)
    }
    if (j.vehicleId && !has(d.vehicles, j.vehicleId)) errors.push(`${n}: אין רכב עם id "${j.vehicleId}"`)
    if (j.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(j.startTime)) errors.push(`${n}: שעת התחלה צריכה להיות HH:mm`)
  })
  for (const id of p.forgetNoteIds) if (!has(d.assistantNotes, id)) errors.push(`אין הערה שמורה עם id "${id}"`)
  for (const id of p.assignShiftIds) if (!has(d.shifts, id)) errors.push(`אין עבודה ביומן עם id "${id}"`)
  p.workers.forEach((w, i) => {
    if (!w.firstName.trim()) errors.push(`עובד ${i + 1}: חסר שם פרטי`)
    for (const c of w.certificationIds) if (!has(d.certifications, c)) errors.push(`עובד ${i + 1}: אין הסמכה עם id "${c}"`)
  })
  for (const item of p.listItems) {
    const e = nameError(item.name, d[item.list])
    if (e) errors.push(`"${item.name}": ${e}`)
  }
  const cars = [...d.vehicles]
  for (const car of p.newVehicles ?? []) {
    const v = newCar(car)
    const e = vehicleError(v, cars)
    if (e) errors.push(`רכב "${car.plate}": ${e}`)
    cars.push(v)
  }
  for (const v of p.editVehicles ?? []) {
    const old = d.vehicles.find((x) => x.id === v.id)
    if (!old) {
      errors.push(`אין רכב עם id "${v.id}"`)
      continue
    }
    const e = vehicleError(fixedCar(old, v), cars.filter((x) => x.id !== v.id))
    if (e) errors.push(`רכב "${plateOf(old)}": ${e}`)
  }
  for (const e of p.journalEntries ?? []) {
    const bad = journalError({ id: '', ...e })
    if (bad) errors.push(`יומן אישי: ${bad}`)
  }
  errors.push(...equipmentErrors(p, d))
  const kinds = [...d.workKinds]
  for (const k of p.newWorkKinds ?? []) {
    const e = nameError(k.name, kinds)
    if (e) errors.push(`סוג עבודה "${k.name}": ${e}`)
    if (!k.staffing.length) errors.push(`סוג עבודה "${k.name}": כמה אנשים ועם איזו הסמכה?`)
    for (const s of k.staffing) for (const c of s.certificationIds) if (!has(d.certifications, c)) errors.push(`סוג עבודה "${k.name}": אין הסמכה עם id "${c}"`)
    kinds.push({ id: '', name: k.name, staffing: [] })
  }
  const templates = [...d.shiftDefinitions]
  for (const t of p.newShiftKinds ?? []) {
    const e = nameError(t.name, templates)
    if (e) errors.push(`תבנית "${t.name}": ${e}`)
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t.endTime)) errors.push(`תבנית "${t.name}": צריך שעת התחלה ושעת סיום HH:mm`)
    templates.push({ id: '', name: t.name, requiredCertificationIds: [], startTime: '', endTime: '' })
  }
  const total = (p.newVehicles?.length ?? 0) + (p.editVehicles?.length ?? 0) + (p.journalEntries?.length ?? 0) + (p.newEquipment?.length ?? 0) + (p.editEquipment?.length ?? 0) + (p.deleteEquipmentIds?.length ?? 0) + (p.newWorkKinds?.length ?? 0) + (p.newShiftKinds?.length ?? 0) + p.jobs.length + p.assignShiftIds.length + p.workers.length + p.listItems.length + p.rememberNotes.length + p.forgetNoteIds.length + editCount(p)
  // Edits are tried on a copy: what the screens would refuse (a worker in two jobs, a missing certification) goes back.
  errors.push(...applyProposal(p, d).errors)
  if (total === 0) errors.push('אין בהצעה שום שינוי')
  return errors
}

/** The job's places: one per person, then the places of its work kinds. Never more than MAX_STAFF. */
export function jobStaffing(j: ProposedJob, d: AppData): { staffing: StaffSlot[]; workKindIds: string[] } {
  let job: { staffing: StaffSlot[]; workKindIds: string[] } = {
    staffing: j.staffing.flatMap((s) =>
      Array.from({ length: Math.max(1, Math.round(s.count)) }, () => (s.certificationIds.length ? { certificationIds: s.certificationIds } : {})),
    ),
    workKindIds: [],
  }
  for (const id of j.workKindIds) {
    const kind = d.workKinds.find((k) => k.id === id)
    if (kind) job = toggleKind(job, kind)
  }
  if (!job.staffing.length) job.staffing = [{}]
  return { staffing: job.staffing.slice(0, MAX_STAFF), workKindIds: job.workKindIds }
}

export interface Applied {
  data: AppData
  changed: Set<keyof AppData>
  report: string[] // Hebrew, spoken after saving: what was done and what could not be
  errors: string[] // what the app refuses (sent back to the model): see proposalErrors
  // Workers the proposal puts in a job while they are in another one at the same time. Applying
  // moves them (the other job is left with an empty place); the manager hears this before the yes.
  conflicts: string[]
  // A worker comes back in the middle of an absence that goes on after the job: the manager is asked
  // whether only for this job or the absence is cancelled (RETURN_ASK), before the yes.
  asksReturn: boolean
}

/** The data after the confirmed proposal; the caller saves each list in `changed`. */
export function applyProposal(p: Proposal, before: AppData, now = new Date()): Applied {
  const d: AppData = { ...before }
  const changed = new Set<keyof AppData>()
  const report: string[] = []
  const at = now.toISOString()

  const remember = p.rememberNotes.map((t) => t.trim()).filter(Boolean)
  const known = new Set([...d.assistantNotes.map((n) => n.text), ...remember])
  const lessons = [...new Set(p.lessons.map((t) => t.trim()).filter((t) => t && !known.has(t)))]
  if (lessons.length) {
    d.assistantNotes = [...d.assistantNotes, ...lessons.map((text) => ({ id: newId(), text, createdAt: at, learned: true as const }))]
    changed.add('assistantNotes')
  }
  if (remember.length || p.forgetNoteIds.length) {
    d.assistantNotes = [...d.assistantNotes.filter((n) => !p.forgetNoteIds.includes(n.id)), ...remember.map((text) => ({ id: newId(), text, createdAt: at }))]
    changed.add('assistantNotes')
    if (remember.length) report.push(remember.length === 1 ? tx('רשמתי לעצמי לזכור את זה') : tx('רשמתי לעצמי {length} דברים לזכור', { length: remember.length }))
    if (p.forgetNoteIds.length) report.push(p.forgetNoteIds.length === 1 ? tx('מחקתי את זה מהזיכרון') : tx('מחקתי {length} דברים מהזיכרון', { length: p.forgetNoteIds.length }))
  }

  for (const item of p.listItems) {
    const list = d[item.list] as { id: string; name: string }[]
    d[item.list] = [...list, { id: newId(), name: item.name.trim() }] as never
    changed.add(item.list)
  }
  if (p.listItems.length) report.push(p.listItems.length === 1 ? tx('הוספתי פריט לרשימה') : tx('הוספתי {length} פריטים לרשימות', { length: p.listItems.length }))

  for (const car of p.newVehicles ?? []) {
    const v = newCar(car)
    d.vehicles = [...d.vehicles, v]
    changed.add('vehicles')
    report.push(tx('הוספתי את רכב {car}', { car: carText(v) }))
  }

  for (const v of p.editVehicles ?? []) {
    const old = d.vehicles.find((x) => x.id === v.id)
    if (!old) continue
    const next = fixedCar(old, v)
    d.vehicles = upsert(d.vehicles, next)
    changed.add('vehicles')
    report.push(tx('עדכנתי את רכב {car}', { car: carText(next) }))
  }

  applyEquipment(p, d, changed, report)

  for (const e of p.journalEntries ?? []) {
    d.journal = [...(d.journal ?? []), cleanEntry({ id: newId(), ...e })]
    changed.add('journal')
    report.push(tx('רשמתי ביומן האישי {start}–{end}', { start: e.start, end: e.end }))
  }

  for (const k of p.newWorkKinds ?? []) {
    const staffing: StaffSlot[] = k.staffing.flatMap((s) => Array.from({ length: Math.max(1, Math.min(MAX_STAFF, Math.round(s.count))) }, () => (s.certificationIds.length ? { certificationIds: s.certificationIds } : {})))
    d.workKinds = [...d.workKinds, { id: newId(), name: k.name.trim(), staffing: staffing.slice(0, MAX_STAFF) }]
    changed.add('workKinds')
    report.push(tx('הוספתי את סוג העבודה {name}', { name: k.name.trim() }))
  }

  for (const t of p.newShiftKinds ?? []) {
    d.shiftDefinitions = [...d.shiftDefinitions, { id: newId(), name: t.name.trim(), requiredCertificationIds: [], startTime: t.startTime, endTime: t.endTime, ...(t.endsNextDay ? { endsNextDay: true } : {}) }]
    changed.add('shiftDefinitions')
    report.push(tx('הוספתי את התבנית {name}', { name: t.name.trim() }))
  }

  for (const w of p.workers) {
    d.workers = [
      ...d.workers,
      {
        id: newId(),
        firstName: w.firstName.trim(),
        lastName: w.lastName.trim(),
        mobilePhone: w.mobilePhone.replace(/[^\d+]/g, '') || undefined,
        certificationIds: w.certificationIds,
        constraints: [],
      },
    ]
    changed.add('workers')
  }
  if (p.workers.length) report.push(p.workers.length === 1 ? tx('הוספתי את {v} לעובדים', { v: p.workers[0].firstName }) : tx('הוספתי {length} עובדים', { length: p.workers.length }))

  const toAssign = [...p.assignShiftIds]
  const crewed: string[] = [] // new jobs with workers named by the manager
  let calendar = 0
  let waiting = 0
  for (const j of p.jobs) {
    const { staffing, workKindIds } = jobStaffing(j, d)
    const car = j.vehicleId ? d.vehicles.find((v) => v.id === j.vehicleId) : undefined
    const base = {
      id: newId(),
      location: j.location.trim(),
      jobDescription: asTaskList(j.jobDescription),
      staffing,
      ...(j.shiftKindId ? { shiftDefinitionId: j.shiftKindId } : {}),
      ...(workKindIds.length ? { workKindIds } : {}),
      ...(car ? { vehicleId: car.id, ...(modelOf(car) ? { vehicleModel: modelOf(car) } : {}) } : {}),
      ...(j.startTime ? { startTime: j.startTime } : {}),
    }
    if (car) report.push(tx('הוספתי לעבודה ב{where} את רכב {car}', { where: base.location || oneLine(base.jobDescription), car: carText(car) }))
    const kind = d.shiftDefinitions.find((s) => s.id === j.shiftKindId)
    const next = { location: j.nextJob.location.trim(), jobDescription: asTaskList(j.nextJob.jobDescription) }
    const hasNext = Boolean(kind?.thenJob && (next.location || next.jobDescription))
    if (j.date) {
      // Workers the manager named must be in the job: "שבץ" fills the rest around them.
      d.shifts = [...d.shifts, { ...base, date: j.date, crew: j.crew, ...(j.crew.length ? { pinnedIds: j.crew.map((c) => c.workerId) } : {}), ...(hasNext ? { nextJob: next } : {}) }]
      changed.add('shifts')
      calendar++
      if (j.autoAssign) toAssign.push(base.id)
      if (j.crew.length) crewed.push(base.id)
    } else {
      // A waiting job has no field for the job after the night: it goes into the note.
      const note = [j.note.trim(), hasNext ? tx('אחרי הלינה: {v}', { v: [next.location, oneLine(next.jobDescription)].filter(Boolean).join(' - ') }) : ''].filter(Boolean).join('. ')
      d.pendingJobs = [...d.pendingJobs, { ...base, reasonIds: [], createdAt: at, ...(note ? { note } : {}) }]
      changed.add('pendingJobs')
      waiting++
    }
  }
  if (calendar) report.push(calendar === 1 ? tx('הוספתי עבודה ליומן') : tx('הוספתי {calendar} עבודות ליומן', { calendar }))
  if (waiting) report.push(waiting === 1 ? tx('הוספתי עבודה לרשימת הממתינות') : tx('הוספתי {waiting} עבודות לרשימת הממתינות', { waiting }))

  const edits = applyEdits(p, d, at, changed)
  report.push(...edits.report)
  toAssign.push(...edits.toAssign)

  // Nobody in two jobs at the same time, from anywhere. A clash with a job this proposal does not
  // touch is a move the manager must confirm (said before the yes, done on it); a clash inside the
  // proposal, or with a closed job, is refused.
  const errors = [...edits.errors]
  const conflicts: string[] = []
  const placed = [...new Set([...crewed, ...edits.touched])]
  for (const id of placed) {
    const shift = d.shifts.find((s) => s.id === id)
    if (!shift) continue
    const busy = busyCrew(shift, d.workers, d.shifts, d.shiftDefinitions)
    const refused = busy.filter((b) => placed.includes(b.other.id) || b.other.closure)
    if (refused.length) errors.push(busyText(refused)!)
    const moves = busy.filter((b) => !refused.includes(b))
    if (!moves.length) continue
    d.shifts = pullFrom(shift, moves.map((b) => b.worker.id), d.shifts, d.shiftDefinitions, {}, at)
    changed.add('shifts')
    for (const { worker, other } of moves) {
      const from = tx('{v} (יום {weekday} {v3})', { v: other.location || oneLine(other.jobDescription), weekday: dayName(other.date), v3: showDate(other.date) })
      const into = shift.location || oneLine(shift.jobDescription)
      conflicts.push(tx('{firstName} כבר משובץ באותו זמן ב{from}. אם תאשר, אעביר אותו ל{into}, ושם יישאר מקום ריק', { firstName: worker.firstName, from, into }))
      report.push(tx('העברתי את {firstName} מ{v} ל{into}', { firstName: worker.firstName, v: other.location || oneLine(other.jobDescription), into }))
    }
  }

  // A worker the manager put in a job (or who moved with it) while sick or away on its days: the
  // manager is asked whether that is over (the user's rule, 2026-11-11). The yes places him and
  // updates his state: sickness saved as the status ends. A dated absence with days still to come
  // around the job asks first: back only for this job (those days are cut out, the rest stays), or
  // the absence is cancelled from now on. A weekly or part-of-day constraint is only said.
  const today = todayIso(now) // the manager's own day, not UTC: in Israel 00:00-02:00 UTC is still yesterday
  let asksReturn = false
  for (const id of placed) {
    const shift = d.shifts.find((s) => s.id === id)
    if (!shift) continue
    // Every reason he is out on those days, not only the first: a vacation and a plain "לא זמין"
    // over the same days are both asked about and both updated (a bug the user found, 2026-11-11).
    for (const m of shift.crew) for (const c of blockingConstraints(d.workers.find((w) => w.id === m.workerId) ?? { constraints: [] }, shift, d.shiftDefinitions)) {
      const worker = d.workers.find((w) => w.id === m.workerId)!
      const kind = c.id === 'sick' ? 'sick' : kindOf(c)
      const what = constraintText(c)
      if (c.id !== 'sick' && (c.when !== 'dates' || c.part || c.nightsOnly)) {
        report.push(tx('שים לב, {firstName}: {v}.', { firstName: worker.firstName, v: what }))
        continue
      }
      const days = shiftDays(shift, d.shiftDefinitions)
      const cut = c.id === 'sick' ? [] : cutAround([c], c, days[0], days.at(-1)!)
      const ask = cut.some((x) => (x.to ?? x.from!) >= today)
      let constraints = worker.constraints
      if (c.id !== 'sick') {
        const from = days[0] < today ? days[0] : today
        constraints = !ask || p.absenceReturn !== 'all' ? cutAround(constraints, c, days[0], days.at(-1)!) : constraints.flatMap((x) => (x.id !== c.id ? [x] : c.from! < from ? [{ ...c, to: addDays(from, -1) }] : []))
      }
      d.workers = upsert(d.workers, c.id === 'sick' ? { ...worker, status: 'active', sickUntil: undefined } : { ...worker, constraints })
      changed.add('workers')
      if (ask) {
        asksReturn = true
        conflicts.push(tx('{firstName} רשום {v}', { firstName: worker.firstName, v: what }))
        report.push(
          p.absenceReturn === 'all'
            ? kind ? tx('עדכנתי ש{firstName} כבר לא {state}', { firstName: worker.firstName, state: ABSENCE_NAMES[kind] }) : tx('עדכנתי ש{firstName} זמין', { firstName: worker.firstName })
            : tx('עדכנתי ש{firstName} זמין רק לעבודה הזו', { firstName: worker.firstName }),
        )
      } else if (kind) {
        conflicts.push(tx('{firstName} רשום {v}. הוא כבר לא {state}? אם תאשר, אשבץ אותו ואעדכן את הסטטוס שלו', { firstName: worker.firstName, v: what, state: ABSENCE_NAMES[kind] }))
        report.push(tx('עדכנתי ש{firstName} כבר לא {state}', { firstName: worker.firstName, state: ABSENCE_NAMES[kind] }))
      } else {
        conflicts.push(tx('{firstName} רשום {v}. הוא כבר זמין? אם תאשר, אשבץ אותו ואעדכן את הסטטוס שלו', { firstName: worker.firstName, v: what }))
        report.push(tx('עדכנתי ש{firstName} זמין', { firstName: worker.firstName }))
      }
    }
  }

  for (const id of toAssign) {
    const shift = d.shifts.find((s) => s.id === id)
    if (!shift) continue
    const staffing = staffingFor(shift.staffing, d.certifications.map((c) => c.id))
    const plan = autoAssign(shift, staffing, { workers: d.workers, records: d.shifts, defs: d.shiftDefinitions })
    d.shifts = upsert(d.shifts, { ...shift, crew: plan.crew })
    changed.add('shifts')
    const where = shift.location || oneLine(shift.jobDescription)
    const names = plan.crew.map((c) => d.workers.find((w) => w.id === c.workerId)).filter((w): w is Worker => Boolean(w)).map((w) => w.firstName)
    report.push(names.length ? tx('ב{where} שיבצתי את {v}', { where, v: names.join(', ') }) : tx('ב{where} לא מצאתי עובדים מתאימים', { where }))
    if (plan.unfilled.length && names.length) report.push(tx('ב{where} נשארו {v}', { where, v: plan.unfilled.length === 1 ? tx('מקום אחד פנוי') : tx('{length} מקומות פנויים', { length: plan.unfilled.length }) }))
  }
  report.push(...edits.warnings)
  // An expired certification is said before the yes, on every job this proposal puts or keeps workers
  // on: named, edited, assigned, or newly in the calendar.
  const staffed = new Set([...placed, ...toAssign, ...d.shifts.filter((s) => !before.shifts.some((b) => b.id === s.id)).map((s) => s.id)])
  const expired = d.shifts.filter((s) => staffed.has(s.id)).flatMap((s) => expiredOnJob(s, d.workers, d.certifications, d.shiftDefinitions))
  conflicts.push(...new Set(expired.map(expiredLine)))
  return { data: d, changed, report, errors, conflicts, asksReturn }
}

/** A dated absence without the days from `first` to `last`: what was before and after them stays. */
function cutAround(list: Constraint[], c: Constraint, first: string, last: string): Constraint[] {
  const from = c.from!
  const to = c.to ?? from
  const parts: Constraint[] = []
  if (from < first) parts.push({ ...c, to: addDays(first, -1) })
  if (to > last) parts.push({ ...c, id: parts.length ? newId() : c.id, from: addDays(last, 1), to })
  return list.flatMap((x) => (x.id === c.id ? parts : [x]))
}

/** The question when a worker comes back in the middle of an absence (asksReturn). */
export const returnAsk = () => tx('הוא חוזר רק לעבודה הזו, או שזה בוטל לגמרי?')

/** The answer to returnAsk, said in Hebrew: "רק לעבודה הזו" or "בוטל לגמרי"; null when it is neither. */
export function returnChoice(said: string): 'job' | 'all' | null {
  if (/בוטל|בוטלה|לגמרי|נגמר|נגמרה|כל ה/.test(said)) return 'all'
  if (/רק|הזו|הזאת|היום|לעבודה/.test(said)) return 'job'
  return null
}

/** The moves of busy workers the manager has to hear before saying yes (empty: none). */
export const proposalConflicts = (p: Proposal, d: AppData) => applyProposal(p, d).conflicts

/**
 * What the proposal removes, worded here from the proposal itself and not by the model (code scan
 * 2026-11-10): the manager hears every deletion before the yes, even when the model's summary left it out.
 */
export function proposalDangers(p: Proposal, d: AppData): string[] {
  const out: string[] = []
  for (const id of p.deleteJobIds) {
    const shift = d.shifts.find((s) => s.id === id)
    const job = d.pendingJobs.find((j) => j.id === id)
    if (shift) out.push(tx('זה ימחק את העבודה ב{where} (יום {weekday} {date})', { where: shift.location || oneLine(shift.jobDescription), weekday: dayName(shift.date), date: showDate(shift.date) }))
    else if (job) out.push(tx('זה ימחק את העבודה הממתינה ב{where}', { where: job.location || oneLine(job.jobDescription) }))
  }
  for (const e of p.editWorkers) {
    const w = d.workers.find((x) => x.id === e.workerId)
    if (!w) continue
    if (e.status === 'inactive') out.push(tx('{name} יסומן כלא פעיל', { name: fullName(w) }))
    for (const cid of e.removeCertificationIds) {
      const cert = d.certifications.find((c) => c.id === cid)
      if (cert && w.certificationIds.includes(cid)) out.push(tx('זה יוריד ל{name} את ההסמכה {cert}', { name: fullName(w), cert: cert.name }))
    }
  }
  return out
}

/**
 * The vehicle of every job in the proposal, worded here from the data and not by the model (the user's
 * rule, 2026-11-15): the read-back always says its last 3 digits, make and model. A vehicle the summary
 * already names that way is not said twice. `said` (Hebrew only): what the manager said; when the make
 * or model in it is not that of the vehicle its digits name, he is corrected ("רכב 345 הוא איסוזו דימקס,
 * לא דאצ'יה") before the yes.
 */
export function proposalVehicles(p: Proposal, d: AppData, said = ''): string[] {
  const out: string[] = []
  const car = (id: string | undefined) => (id ? d.vehicles.find((v) => v.id === id) : undefined)
  const whereOf = (id: string) => {
    const r = d.shifts.find((s) => s.id === id) ?? d.pendingJobs.find((x) => x.id === id)
    return r ? r.location || oneLine(r.jobDescription) : ''
  }
  const cars = [
    ...p.jobs.map((j) => ({ v: car(j.vehicleId), where: j.location.trim() || oneLine(j.jobDescription) })),
    ...p.editJobs.map((j) => ({ v: car(j.vehicleId), where: j.location.trim() || whereOf(j.id) })),
  ].filter((c): c is { v: Vehicle; where: string } => Boolean(c.v))
  if (said) {
    const ws = said.replace(/[?!.,״"׳:;]/g, ' ').split(/\s+/).filter(Boolean)
    const ref = readCar(ws, new Array<boolean>(ws.length).fill(false), d.vehicles, () => false)
    const pick = ref?.wrong.length ? pickCar(ref, d.vehicles) : null
    // Said already, by the free path or by the model ("..., לא דאצ'יה"): not twice.
    const told = (w: string) => p.summary.includes(`לא ${w}`) || p.summary.includes(`לא ${w.replace(/^(?:ו?[הבל]|ו)(?=.{3,})/, '')}`)
    if (pick?.kind === 'one' && cars.some((c) => c.v.id === pick.vehicle.id) && !p.summary.includes(pick.note) && !ref!.wrong.some(told)) out.push(pick.note)
  }
  for (const c of cars) if (!saysCar(p.summary, c.v)) out.push(tx('רכב לעבודה ב{where}: {car}.', { where: c.where, car: carText(c.v) }))
  return out
}

/** The summary with lines the app adds (proposalVehicles) said before the closing question. */
export function summaryWith(summary: string, lines: string[]): string {
  if (!lines.length) return summary
  const ask = tx('לאשר, או שיש עוד תיקון?')
  const at = summary.lastIndexOf(ask)
  if (at < 0) return `${summary.trim()} ${lines.join(' ')}`
  return `${summary.slice(0, at).trim()} ${lines.join(' ')} ${ask}`.trim()
}

/** The spoken proposal: the model's summary, with any move of a busy worker said before the question. */
export function summaryWithConflicts(summary: string, conflicts: string[]): string {
  if (!conflicts.length) return summary
  const ask = tx('לאשר, או שיש עוד תיקון?')
  const body = summary.replace(ask, '').trim().replace(/[.,]$/, '')
  return tx('{body}. שים לב: {v}. לאשר, או שיש עוד תיקון?', { body, v: conflicts.join('. ') })
}

// "כן", "מאשר", "תאשר", "בצע", "סגור" and the like, said alone, after a proposal.
const YES = /^(כן|כן כן|מאשר|אשר|תאשר|אישור|מאושר|בצע|תבצע|סגור|יאללה|אוקיי|אוקי|בסדר|נכון|יופי|סבבה|כן לאשר|כן תאשר|כן מאשר|לאשר)$/
// The same in the other languages of the app (src/i18n/languages.ts).
const YES_OTHER = /^(yes|yeah|yep|ok|okay|sure|confirm|approve|go ahead|do it|نعم|أجل|موافق|تمام|أكيد|да|давай|подтверждаю|хорошо|ок|sí|si|vale|confirmo|claro|oui|d'accord|je confirme|ja|jawohl|bestätigen|sim|confirmo|pode|是|是的|好|好的|确认|对|हाँ|हां|ठीक है|জি|হ্যাঁ|ঠিক আছে|جی|ہاں|ٹھیک ہے|ya|oke|setuju|はい|お願いします|evet|tamam|onaylıyorum)$/i
export const isYes = (said: string) => {
  const s = said.trim().replace(/[.,!?。！、،]/g, '').replace(/\s+/g, ' ')
  return YES.test(s) || YES_OTHER.test(s)
}

// The proposal tool is not strict (its full grammar is over the API's limit), so a field may be
// missing or of the wrong kind. Everything the app reads is given its empty value here.
const S = (v: unknown) => (typeof v === 'string' ? v : '')
const B = (v: unknown) => v === true
const SS = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const A = <T>(v: unknown, f: (o: Record<string, unknown>) => T): T[] =>
  Array.isArray(v) ? v.filter((o): o is Record<string, unknown> => !!o && typeof o === 'object').map(f) : []
const lines = (v: unknown) => A(v, (s) => ({ count: Number(s.count) || 1, certificationIds: SS(s.certificationIds) }))
const LISTS: ListName[] = ['places', 'jobTypes', 'certifications', 'postponeReasons', 'departments']
const OUTCOMES = ['done', 'partial', 'postponed', 'cancelled'] as const
const STATUSES = ['', 'active', 'sick', 'inactive'] as const

const equipFields = (e: Record<string, unknown>) => ({ name: S(e.name), type: S(e.type), model: S(e.model), lastCheck: S(e.lastCheck), condition: S(e.condition), location: S(e.location) })

/** The gear an edit leaves ('' / 0 = as it was), cleaned like the screen cleans it. */
const fixedGear = (old: EquipmentItem, e: Partial<EquipmentFields>): EquipmentItem =>
  cleanItem({ ...old, name: e.name || old.name, type: e.type || old.type, model: e.model || old.model, lastCheck: e.lastCheck || old.lastCheck, quantity: e.quantity || old.quantity, condition: e.condition || old.condition, location: e.location || old.location })

function equipmentErrors(p: Proposal, d: AppData): string[] {
  const out: string[] = []
  const list = d.equipment ?? []
  const check = (n: string, it: EquipmentItem) => {
    const e = itemError(it) ?? (!(EQUIPMENT_TYPES as readonly string[]).includes(it.type) ? `אין סוג ציוד "${it.type}"` : !(CONDITIONS as readonly string[]).includes(it.condition) ? `אין מצב "${it.condition}"` : null)
    if (e) out.push(`ציוד ${n}: ${e}`)
  }
  for (const e of p.newEquipment ?? []) check(`"${e.name}"`, cleanItem({ ...blankItem('new'), ...e }))
  for (const e of p.editEquipment ?? []) {
    const old = list.find((x) => x.id === e.id)
    if (old) check(`"${old.name}"`, fixedGear(old, e))
    else out.push(`אין ציוד עם id "${e.id}"`)
  }
  for (const id of p.deleteEquipmentIds ?? []) if (!list.some((x) => x.id === id)) out.push(`אין ציוד עם id "${id}"`)
  return out
}

function applyEquipment(p: Proposal, d: AppData, changed: Set<keyof AppData>, report: string[]) {
  const before = d.equipment ?? []
  let list = before
  for (const e of p.newEquipment ?? []) {
    const it = cleanItem({ ...blankItem(newId()), ...e })
    list = [...list, it]
    report.push(tx('הוספתי לציוד: {name}', { name: it.name }))
  }
  for (const e of p.editEquipment ?? []) {
    const old = list.find((x) => x.id === e.id)
    if (!old) continue
    list = upsert(list, fixedGear(old, e))
    report.push(tx('עדכנתי את הציוד: {name}', { name: old.name }))
  }
  for (const id of p.deleteEquipmentIds ?? []) {
    const old = list.find((x) => x.id === id)
    if (!old) continue
    list = list.filter((x) => x.id !== id)
    report.push(tx('מחקתי מהציוד: {name}', { name: old.name }))
  }
  if (list !== before) {
    d.equipment = list
    changed.add('equipment')
  }
}

/** A vehicle card with the fields the manager corrected ('' = as it was). */
const fixedCar = (old: Vehicle, c: { plate: string; make: string; model: string }) =>
  cleanVehicle({ ...old, values: { ...old.values, ...(c.plate ? { [PLATE]: c.plate } : {}), ...(c.make ? { [MAKE]: c.make } : {}), ...(c.model ? { [MODEL]: c.model } : {}) } })

/** A vehicle card from what the manager said: plate, make, model (src/lib/vehicles.ts). */
const newCar = (c: { plate: string; make: string; model: string }) => cleanVehicle({ id: newId(), values: { [PLATE]: c.plate, [MAKE]: c.make, [MODEL]: c.model } })

export function normalizeProposal(raw: unknown): Proposal {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    summary: S(p.summary),
    jobs: A(p.jobs, (j) => {
      const next = (j.nextJob && typeof j.nextJob === 'object' ? j.nextJob : {}) as Record<string, unknown>
      return {
        date: S(j.date),
        shiftKindId: S(j.shiftKindId),
        location: S(j.location),
        jobDescription: S(j.jobDescription),
        staffing: lines(j.staffing),
        workKindIds: SS(j.workKindIds),
        note: S(j.note),
        autoAssign: B(j.autoAssign),
        nextJob: { location: S(next.location), jobDescription: S(next.jobDescription) },
        crew: A(j.crew, (m) => ({ workerId: S(m.workerId) })).filter((m, k, list) => m.workerId && list.findIndex((x) => x.workerId === m.workerId) === k),
        vehicleId: S(j.vehicleId),
        startTime: S(j.startTime),
      }
    }),
    assignShiftIds: SS(p.assignShiftIds),
    workers: A(p.workers, (w) => ({ firstName: S(w.firstName), lastName: S(w.lastName), mobilePhone: S(w.mobilePhone), certificationIds: SS(w.certificationIds) })),
    listItems: A(p.listItems, (i) => ({ list: i.list as ListName, name: S(i.name) })).filter((i) => LISTS.includes(i.list)),
    newVehicles: A(p.newVehicles, (v) => ({ plate: S(v.plate), make: S(v.make), model: S(v.model) })),
    editVehicles: A(p.editVehicles, (v) => ({ id: S(v.id), plate: S(v.plate), make: S(v.make), model: S(v.model) })).filter((v) => v.id),
    newEquipment: A(p.newEquipment, (e) => ({ ...equipFields(e), quantity: Number(e.quantity) || 1 })),
    editEquipment: A(p.editEquipment, (e) => ({ id: S(e.id), ...equipFields(e), quantity: Math.floor(Number(e.quantity)) || 0 })).filter((e) => e.id),
    deleteEquipmentIds: SS(p.deleteEquipmentIds),
    journalEntries: A(p.journalEntries, (e) => ({ date: S(e.date), start: S(e.start), end: S(e.end), text: S(e.text) })),
    newWorkKinds: A(p.newWorkKinds, (k) => ({ name: S(k.name), staffing: lines(k.staffing) })),
    newShiftKinds: A(p.newShiftKinds, (t) => ({ name: S(t.name), startTime: S(t.startTime), endTime: S(t.endTime), endsNextDay: B(t.endsNextDay) })),
    rememberNotes: SS(p.rememberNotes),
    lessons: SS(p.lessons),
    forgetNoteIds: SS(p.forgetNoteIds),
    editJobs: A(p.editJobs, (j) => ({
      id: S(j.id),
      date: S(j.date),
      shiftKindId: S(j.shiftKindId),
      location: S(j.location),
      jobDescription: S(j.jobDescription),
      staffing: lines(j.staffing),
      autoAssign: B(j.autoAssign),
      vehicleId: S(j.vehicleId),
      lodgingPlace: S(j.lodgingPlace),
      lodgingApproved: S(j.lodgingApproved),
    })),
    setCrews: A(p.setCrews, (c) => ({ shiftId: S(c.shiftId), crew: A(c.crew, (m) => ({ workerId: S(m.workerId) })) })),
    closeJobs: A(p.closeJobs, (c) => ({ shiftId: S(c.shiftId), outcome: (OUTCOMES as readonly string[]).includes(S(c.outcome)) ? (c.outcome as (typeof OUTCOMES)[number]) : 'done', note: S(c.note), reasonIds: SS(c.reasonIds) })),
    deleteJobIds: SS(p.deleteJobIds),
    editWorkers: A(p.editWorkers, (w) => ({
      workerId: S(w.workerId),
      mobilePhone: S(w.mobilePhone),
      addCertificationIds: SS(w.addCertificationIds),
      removeCertificationIds: SS(w.removeCertificationIds),
      departmentId: S(w.departmentId),
      firstName: S(w.firstName),
      lastName: S(w.lastName),
      notes: S(w.notes),
      birthDate: S(w.birthDate),
      address: S(w.address),
      emergencyPhone: S(w.emergencyPhone),
      emergencyName: S(w.emergencyName),
      idNumber: S(w.idNumber),
      personalNumber: S(w.personalNumber),
      certExpiry: A(w.certExpiry, (c) => ({ certificationId: S(c.certificationId), until: S(c.until) })).filter((c) => c.certificationId),
      certStars: A(w.certStars, (c) => ({ certificationId: S(c.certificationId), stars: typeof c.stars === 'number' ? Math.round(c.stars) : 0 })).filter((c) => c.certificationId),
      removeConstraintIds: SS(w.removeConstraintIds),
      status: (STATUSES as readonly string[]).includes(S(w.status)) ? (S(w.status) as (typeof STATUSES)[number]) : '',
      sickUntil: S(w.sickUntil),
    })),
    addConstraints: A(p.addConstraints, (c) => ({
      workerId: S(c.workerId),
      from: S(c.from),
      to: S(c.to),
      nightsOnly: B(c.nightsOnly),
      note: S(c.note),
      kind: (['vacation', 'study', 'reserve', 'course', 'sick'] as const).find((k) => k === c.kind) ?? '',
    })),
  }
}

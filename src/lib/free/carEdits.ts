import { type AppData, type Proposal, normalizeProposal } from '../assistant'
import { isWaiting } from '../shifts'
import type { Vehicle } from '../../types/models'
import { CAR_WORD, carText } from '../vehicleRef'
import { JOB_VERBS, dayText, plus, words, bare } from './words'
import type { Learned, Local } from './types'
import { find } from './find'
import { isCar, carAnswer } from './carAnswer'
import { jobProposal } from './jobs'

// ---- Vehicles: "תוסיף לעבודה בערד את רכב 678" (the user's request, 2026-11-15, built in) ----
//
// A vehicle is named by the last 3 digits of its plate, in digits or in words, maybe with its make or
// model (src/lib/vehicleRef.ts). Every read-back says the 3 digits, make and model. A make or model that
// is not that of the vehicle the digits name is corrected before the yes; two vehicles that fit: which.

const CAR_VERBS = new Set([...JOB_VERBS, 'תצרף', 'צרף', 'לצרף', 'תקצה', 'הקצה', 'תחליף', 'החלף', 'להחליף', 'תעדכן', 'עדכן', 'תן', 'תיתן', 'תביא', 'הבא', 'שייך', 'תשייך'])
// "לעבודה", "בעבודה", "העבודה": a job that exists.
export const CAR_JOB = /^ו?(?:[לב]ה?|ה)עבוד(?:ה|ת)$/
// Words of a correction or of the request itself, with no value in them.
const CAR_FIX = /^(?:לא|רגע|סליחה|בעצם|טעיתי|במקום|אופס|תתקן|תקן|אלא|ל|לה|את|שיהיה|יהיה|שיצא|יצא|יוצא|גם|שם|אליה|אותו|הזה|זה|נכון|כן|יותר|טוב)$/
const carWordOk = (w: string, b: string) => CAR_VERBS.has(w) || CAR_VERBS.has(b) || CAR_JOB.test(w) || CAR_WORD.test(w) || CAR_FIX.test(w) || CAR_FIX.test(b)

/** Putting a vehicle in a job that exists: what is changed and how it is said. */
function carEdit(job: { id: string; location: string; jobDescription: string; date?: string; vehicleId?: string }, v: Vehicle, note: string, d: AppData, now: Date): Proposal {
  const where = job.location || job.jobDescription.split('\n')[0].replace(/^\d+\.\s*/, '')
  const when = job.date ? ` ${dayText(job.date, now)}` : ''
  const old = job.vehicleId && job.vehicleId !== v.id ? (d.vehicles ?? []).find((x) => x.id === job.vehicleId) : undefined
  return {
    ...normalizeProposal({}),
    summary: `${note ? `${note} ` : ''}לעבודה ב${where}${when} אוסיף את רכב ${carText(v)}${old ? `, במקום רכב ${carText(old)}` : ''}. לאשר, או שיש עוד תיקון?`,
    editJobs: [{ id: job.id, date: '', shiftKindId: '', location: '', jobDescription: '', staffing: [], autoAssign: false, vehicleId: v.id }],
  }
}

/** "תוסיף לעבודה בערד מחר את רכב 678": the one job that place and day name, from today on. */
export function carToJob(text: string, d: AppData, L: Learned, now: Date): Local {
  const f = find(text, d, L.aliases, now, L.protect)
  if (!f.vehicle || f.workerIds.length || f.unsure.length || f.staffing.length || f.description) return null
  if (!words(text).some((w) => CAR_JOB.test(w))) return null
  const rest = f.rest.map(bare)
  if (!f.rest.some((w, k) => CAR_VERBS.has(w) || CAR_VERBS.has(rest[k]))) return null
  if (!f.rest.every((w, k) => carWordOk(w, rest[k]))) return null
  if (!f.location && !f.date) return null // which job: Claude knows the conversation
  const today = plus(now, 0)
  const fits = (r: { location: string; shiftDefinitionId?: string }) => (!f.location || r.location === f.location) && (!f.shiftKindId || r.shiftDefinitionId === f.shiftKindId)
  const jobs = [
    ...d.shifts.filter((s) => !s.closure && s.date >= today && (!f.date || s.date === f.date) && fits(s)),
    ...(f.date ? [] : d.pendingJobs.filter((j) => isWaiting(j, d.shifts) && fits(j))),
  ]
  if (!jobs.length) {
    const what = [f.location ? `ב${f.location}` : '', f.date ? dayText(f.date, now) : ''].filter(Boolean).join(' ')
    return { kind: 'say', text: `לא מצאתי עבודה ${what}. אפשר לומר שוב עם המקום והיום של העבודה.` }
  }
  if (jobs.length > 1) return null
  const a = carAnswer(text, f.vehicle, d)
  if (!isCar(a)) return a
  const job = jobs[0]
  if (job.vehicleId === a.vehicle.id) return { kind: 'say', text: `${a.note ? `${a.note} ` : ''}רכב ${carText(a.vehicle)} כבר בעבודה הזו.` }
  return { kind: 'propose', proposal: carEdit(job, a.vehicle, a.note, d, now) }
}

/**
 * A vehicle said while a proposal made here waits for the yes ("לא, רכב 812", "תוסיף לעבודה את רכב 678"):
 * the same proposal with that vehicle, read back again. Null when it is anything more, or the proposal
 * is more than one job.
 */
export function carFix(text: string, p: Proposal, d: AppData, L: Learned, now = new Date()): Local {
  const f = find(text, d, L.aliases, now, L.protect)
  if (!f.vehicle || f.workerIds.length || f.unsure.length || f.staffing.length || f.description || f.date || f.location || f.shiftKindId) return null
  const rest = f.rest.map(bare)
  if (!f.rest.every((w, k) => carWordOk(w, rest[k]))) return null
  const others = [p.newVehicles ?? [], p.assignShiftIds, p.workers, p.listItems, p.rememberNotes, p.forgetNoteIds, p.lessons, p.setCrews, p.closeJobs, p.deleteJobIds, p.editWorkers, p.addConstraints].some((x) => x.length)
  if (others) return null
  const j = p.jobs[0]
  const e = p.editJobs[0]
  const job = p.jobs.length === 1 && !p.editJobs.length && !j.crew.length && !j.workKindIds.length && !j.nextJob.location && !j.nextJob.jobDescription && !j.note ? j : null
  const edit = !p.jobs.length && p.editJobs.length === 1 && !e.date && !e.shiftKindId && !e.location && !e.jobDescription && !e.staffing.length && !e.autoAssign ? e : null
  const target = edit ? (d.shifts.find((s) => s.id === edit.id) ?? d.pendingJobs.find((x) => x.id === edit.id)) : undefined
  if (!job && !target) return null
  const a = carAnswer(text, f.vehicle, d, p)
  // No such vehicle: said, and the proposal stays as it was.
  if (isCar(a)) return carFixed(a, job, target, d, now)
  if (a?.kind === 'say') return { kind: 'propose', proposal: { ...p, summary: `${a.text} ${p.summary}` } }
  return a
}

function carFixed(a: { vehicle: Vehicle; note: string }, job: Proposal['jobs'][number] | null, target: { id: string; location: string; jobDescription: string; date?: string; vehicleId?: string } | undefined, d: AppData, now: Date): Local {
  if (job) return { kind: 'propose', proposal: jobProposal({ date: job.date, shiftKindId: job.shiftKindId, location: job.location, jobDescription: job.jobDescription, staffing: job.staffing, autoAssign: job.autoAssign, vehicleId: a.vehicle.id }, d, now, a.note) }
  return { kind: 'propose', proposal: carEdit(target!, a.vehicle, a.note, d, now) }
}

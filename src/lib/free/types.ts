import type { Proposal, Screen } from '../assistant'
import type { Edits } from '../assistantEdits'
import type { Hint } from '../hint'
import type { SolverOption } from '../solvers'

export interface Learned {
  job: { words: string[][] } // action words of each learned example (the built-in verbs come on top: JOB_VERBS)
  sick: { words: string[][]; needsDate: boolean }
  aliases: Record<string, string> // a word of the manager's -> certification id
  protect: Set<string> // learned action words: never read as a worker's name
  // Words the manager said around confirmed requests of more than one kind ("תקשיב" before a job and
  // before a sickness): they carry no action, so layer 1 drops them anywhere (templates layer 3).
  filler?: Set<string>
}

export type JobField = 'date' | 'shiftKindId' | 'location' | 'jobDescription' | 'staffing'

export interface PendingJob {
  job: { date: string; shiftKindId: string; location: string; jobDescription: string; staffing: { count: number; certificationIds?: string[] }[]; autoAssign: boolean; vehicleId?: string; startTime?: string; crew?: string[] }
  missing: JobField[]
  note?: string // said first in the read-back: a vehicle whose make or model was said wrong
  kindOpen?: boolean // the manager said he does not know the kind yet: it is not asked again
  pinned?: string[] // "מתי יוסי וניר פנויים" (src/lib/freeDates.ts): the answer leads to the days they are free
}

/** The jobs (ids, the one asked about first) that still lack a place or a description: "תשלים חוסרים" asks about them one by one. */
export interface PendingFill {
  ids: string[]
}

export type Local =
  | { kind: 'open'; screen: Screen; hint?: Hint; text: string }
  | { kind: 'say'; text: string }
  | { kind: 'propose'; proposal: Proposal }
  | { kind: 'advise'; spoken: string; options: SolverOption[]; extra: Edits; extraText: string }
  | { kind: 'ask'; question: string; pending: PendingJob }
  | { kind: 'fill'; question: string; pending: PendingFill }
  | { kind: 'which'; question: string; pending: PendingWho }
  | { kind: 'whichCar'; question: string; pending: PendingCar }
  | null

/** Vehicles that fit what was said about equally ("רכב 345" and two plates end with it): which one. */
export interface PendingCar {
  text: string // the sentence as said
  at: number // where the vehicle is in it (words)
  n: number // how many words it took
  ids: string[] // the vehicles it may be
  base?: Proposal // a correction of this proposal ("לא, רכב 345"), not a new request
}

/** A name said that is about equally close to more than one worker, waiting for the manager to say which. */
export interface PendingWho {
  text: string // the sentence as said
  at: number // where the name is in it (words)
  n: number // how many words the name took
  ids: string[] // the workers it may be
}

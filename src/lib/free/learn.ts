import type { AppData, Proposal } from '../assistant'
import { closeName } from '../nameMatch'
import type { AssistantExample, ExampleAction } from '../../types/models'
import { normalize, type Reader } from '../voiceNormalize'
import { NUMBERS, ASSIGN, words, bare, singular, isValue, JOB_VERBS, NEW_WORDS, NOT_DESCRIPTION, WORKER_VERBS, NOT_CREW, MOVE, CORRECTION } from './words'
import type { Learned } from './types'
import { partOfLonger, find } from './find'

// ---- What was learned from Claude's confirmed actions ----

/** What a confirmed proposal teaches, if it is an action the app can learn (one new job, or one worker sick). */
export function exampleAction(p: Proposal, asked: string[]): ExampleAction | undefined {
  if (!asked.length) return undefined
  // Notes and lessons may come with any action; they do not change what the action is.
  const others = p.assignShiftIds.length + p.workers.length + p.closeJobs.length + p.deleteJobIds.length
  // A new place or job type may be added to the lists together with the job.
  if (p.jobs.length === 1 && !others && !p.editJobs.length && !p.addConstraints.length && !p.editWorkers.length && !p.setCrews.length && !p.jobs[0].crew.length) {
    const j = p.jobs[0]
    return {
      type: 'job',
      said: asked.join(' / ').slice(0, 400),
      job: { date: j.date, shiftKindId: j.shiftKindId, location: j.location, jobDescription: j.jobDescription, staffing: j.staffing.map((s) => ({ count: s.count, ...(s.certificationIds[0] ? { certId: s.certificationIds[0] } : {}) })), autoAssign: j.autoAssign },
    }
  }
  const sick = p.editWorkers.filter((w) => w.status === 'sick')
  // A replacement picked for him (crews, a moved job) and an absence of the same worker may come with it.
  const otherWorker = p.addConstraints.some((c) => c.workerId !== sick[0]?.workerId)
  if (sick.length === 1 && p.editWorkers.length === 1 && !p.jobs.length && !others && !p.listItems.length && !otherWorker) {
    // Only the first sentence: the rest is the choice of a replacement.
    return { type: 'sick', said: asked[0].slice(0, 200), workerId: sick[0].workerId, until: sick[0].sickUntil }
  }
  // A sickness ahead ("חולה מחר") is saved as an absence on that day.
  const absence = p.addConstraints
  if (!sick.length && absence.length === 1 && /מחל|חול/.test(absence[0].note) && !p.editWorkers.length && !p.jobs.length && !others && !p.listItems.length) {
    return { type: 'sick', said: asked[0].slice(0, 200), workerId: absence[0].workerId, until: absence[0].to || absence[0].from }
  }
  return undefined
}

export function learn(examples: AssistantExample[], d: AppData): Learned {
  const L: Learned = { job: { words: [] }, sick: { words: [], needsDate: false }, aliases: {}, protect: new Set(), filler: new Set() }
  for (const ex of examples) {
    const a = ex.action
    if (!a) continue
    const then = new Date(ex.createdAt)
    // Learn from the sentence as layer 1 reads it: no filler, labels, time or corrected values in the template.
    const n = normalize(a.said, reader(d, L, then))
    const text = 'claude' in n ? a.said : n.text
    if (a.type === 'job') {
      let f = find(text, d, L.aliases, then)
      // A certification Claude understood by a word the list does not hold: the word after its count is its name.
      // Examples saved while roles existed have no `certId` and teach nothing here.
      const ws = words(text)
      for (const s of a.job.staffing) {
        if (!s.certId || f.staffing.some((x) => x.certId === s.certId)) continue
        const i = ws.findIndex((w, k) => NUMBERS[ws[k - 1] ?? ''] === s.count && f.rest.includes(w))
        if (i >= 0 && !partOfLonger(singular(bare(ws[i])), s.certId, d)) L.aliases[singular(bare(ws[i]))] = s.certId
      }
      f = find(text, d, L.aliases, then)
      // The action's own values are slots, never part of the template, also when the lists did not explain them.
      const slots = slotWords([a.job.jobDescription, a.job.location])
      L.job.words.push(f.rest.map(bare).filter((w, k) => !slots.has(w) && !slots.has(f.rest[k]) && !isValue(w) && !ASSIGN.test(w)))
    } else {
      const f = find(text, d, L.aliases, then)
      const w = d.workers.find((x) => x.id === a.workerId)
      // The worker's name is a slot: it is the name said, however it was spelled.
      const name = f.rest.filter((x) => w && (closeName(x, w.firstName) || closeName(bare(x), w.firstName) || closeName(x, w.lastName)))
      if (!f.workerIds.includes(a.workerId) && !name.length) continue // the sentence does not name him
      L.sick.words.push(f.rest.filter((x) => !name.includes(x)).map(bare).filter((x) => !isValue(x)))
    }
  }
  for (const ws of [...L.job.words, ...L.sick.words]) for (const w of ws) L.protect.add(w)
  // Learned from repeats: a word left around confirmed requests of both kinds is filler, not an action.
  const jobWords = new Set(L.job.words.flat())
  for (const w of new Set(L.sick.words.flat())) if (jobWords.has(w) && fillerOk(w)) L.filler!.add(w)
  // Built in, from the first time (the user's request): "<worker> חולה <when>". Learned phrasings add to it.
  L.sick.words.push(['חולה'])
  // Speech recognition often hears "X חולה" as "X כחולה" ("blue"; the log, 2026-11-23, 3 times).
  L.sick.words.push(['כחולה'])
  L.sick.needsDate = false
  return L
}

/** The words of a value (a place, a description): each also without its ב/ל/ה. */
const slotWords = (values: string[]) => new Set(values.flatMap((v) => words(v ?? '')).flatMap((w) => [w, bare(w)]))

/** A word that may be learned as filler: never a verb, an action, a question, a correction or a negation. */
const fillerOk = (w: string) =>
  w.length >= 2 &&
  !/\d/.test(w) &&
  !JOB_VERBS.has(w) &&
  !WORKER_VERBS.has(w) &&
  !NEW_WORDS.has(w) &&
  !ASSIGN.test(w) &&
  !MOVE.test(w) &&
  !NOT_CREW.test(w) &&
  !NOT_DESCRIPTION.test(w) &&
  !CORRECTION.test(w) &&
  !/^(?:עבוד[הת]|משמרת|חולה|כחולה|חולים|מחלה|פצוע|פנוי|אילוץ|חופש|רכב)$/.test(w)

/** How layer 1 reads words with this team's lists and what was learned. */
export const reader = (d: AppData, L: Learned, now: Date): Reader => {
  // Layer 1 reads only bits of the sentence, many times: without vehicles (slow to match by sound, and a
  // correction of a vehicle goes to Claude anyway). The whole sentence is read again with them after.
  return { read: (said) => find(said, d, L.aliases, now, L.protect, true), words, filler: L.filler }
}

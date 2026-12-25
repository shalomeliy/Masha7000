import type { AppData } from '../assistant'
import { freeDates } from '../freeDates'
import { normalize } from '../voiceNormalize'
import { absence, assignToJob, closeJob } from '../freeEdits'
import type { Learned, Local } from './types'
import { reader } from './learn'
import { fixed } from './answers'
import { learnedJob } from './jobs'
import { learnedSick } from './sick'
import { newWorker } from './newWorker'
import { moveJob } from './move'
import { carToJob } from './carEdits'
import { fillGaps } from './fillGaps'

// ---- Handling a sentence ----

/** The first sentence of a conversation: handled here, or null for Claude. */
export function handleFree(text: string, d: AppData, L: Learned, now = new Date()): Local {
  // Read before layer 1: "לא יכול" and "לא בוצעה" are values here, not corrections.
  const done = fixed(text, d, now) ?? fillGaps(text, d, now) ?? newWorker(text, d, now) ?? moveJob(text, d, L, now) ?? absence(text, d, L, now) ?? closeJob(text, d, L, now) ?? assignToJob(text, d, L, now)
  if (done) return done
  // Layer 1 of the templates: corrections inside the sentence, a start time, labels and filler.
  const n = normalize(text, reader(d, L, now))
  if ('claude' in n) return null
  const t = n.text
  // A start time belongs only to a new job.
  if (n.startTime) {
    const r = learnedJob(t, d, L, now, n.startTime)
    // "למי התכוונת": the sentence is read again with the full name, with its time.
    return r?.kind === 'which' ? { ...r, pending: { ...r.pending, text: `${r.pending.text} בשעה ${n.startTime}` } } : r
  }
  return freeDates(t, d, L, now) ?? learnedSick(t, d, L, now) ?? carToJob(t, d, L, now) ?? learnedJob(t, d, L, now)
}

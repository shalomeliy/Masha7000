import type { AppData } from './assistant'
import { normalize } from './voiceNormalize'
import { said, NOT_DESCRIPTION, OTHER_JOB, ASSIGN, plus, words, bare, WORKER_VERBS, PHONE, NOT_CREW, iso } from './free/words'
import type { Learned } from './free/types'
import { find } from './free/find'
import { reader } from './free/learn'
import { jobSaid, isJobWord } from './free/jobs'
import { CAR_JOB } from './free/carEdits'
export { NOT_DESCRIPTION, WORK_START, OTHER_JOB, FILLER, plus, words, bare, dayText } from './free/words'
export { type Learned, type PendingJob, type Local, type PendingCar, type PendingWho } from './free/types'
export { QUESTIONS, missingOf } from './free/jobFields'
export { type Found, find } from './free/find'
export { exampleAction, learn, reader } from './free/learn'
export { whoSick, whoWorks } from './free/answers'
export { continueJob } from './free/jobs'
export { sickPlan, nearWorkers } from './free/sick'
export { carFix } from './free/carEdits'
export { handleFree } from './free/handle'
export { continueWho, pickedOption, continueCar } from './free/followUps'
export { type Split, splitFree, joinSummaries, mergeProposals, knownResult, claudePart } from './free/split'

// Voice commands the app does by itself, free and instant, without asking Claude (the user's request,
// 2026-11-07: spend the Anthropic credit only on what really needs it). Two kinds:
//  - a fixed core: open a screen, the assistant's buttons, "who works tomorrow";
//  - actions learned from Claude: every confirmed request keeps what was said and what was done
//    (AssistantExample.action). From these the app learns the action words ("תפתח עבודה", "חולה"),
//    words of the manager's own that its lists do not have ("מטפסים" = טפסן), and which details the
//    action needs. A new request said the same way, with other names, days and places, is then done here.
// Safety: a request is handled here only when every word of it is explained; anything else goes to
// Claude. Nothing is saved without the manager's yes, as with Claude. Spikes: docs/spikes/free-commands.md,
// docs/spikes/learn-actions.md. Hebrew only: in another language everything goes to Claude.

// ---- Why a sentence went to Claude (the "what went to Claude" log, src/lib/claudeLog.ts) ----

/**
 * For a first sentence that handleFree did not do: why not, and what the free path did understand.
 * Written for the developer who reads the log and teaches the next action (skill free-commands), so in English.
 */
export function whyNotFree(said: string, d: AppData, L: Learned, now = new Date()): { reason: string; understood: string } {
  const n = normalize(said, reader(d, L, now))
  if ('claude' in n) return { reason: `layer 1 (corrections, time, labels): ${n.claude}`, understood: whyNotFreeText(said, d, L, now).understood }
  return whyNotFreeText(n.text, d, L, now)
}
function whyNotFreeText(text: string, d: AppData, L: Learned, now: Date): { reason: string; understood: string } {
  const f = find(text, d, L.aliases, now, L.protect)
  const rest = f.rest.map(bare)
  const q = (ws: string[]) => ws.map((w) => `"${w}"`).join(', ')
  const workerName = (id: string) => d.workers.find((x) => x.id === id)?.firstName ?? id
  const parts = [
    f.workerIds.length ? `workers: ${f.workerIds.map(workerName).join(', ')}` : '',
    f.unsure.length ? `names close to more than one worker: ${f.unsure.map((u) => u.ids.map(workerName).join('/')).join('; ')}` : '',
    f.date ? `date: ${f.date}` : '',
    f.location ? `place: ${f.location}` : '',
    f.shiftKindId ? `kind: ${d.shiftDefinitions.find((s) => s.id === f.shiftKindId)?.name ?? f.shiftKindId}` : '',
    f.staffing.length ? `certifications: ${f.staffing.map((s) => `${s.count} ${s.certId ? (d.certifications.find((c) => c.id === s.certId)?.name ?? s.certId) : 'any worker'}`).join(', ')}` : '',
    f.description ? `job type: ${f.description}` : '',
    f.vehicle ? `vehicle: ${f.vehicle.digits || f.vehicle.said.join(' ')} (${f.vehicle.ids.length} fit${f.vehicle.wrong.length ? `, make/model said wrong: ${f.vehicle.wrong.join(' ')}` : ''})` : '',
    f.rest.length ? `not understood: ${q(f.rest)}` : '',
  ]
  const understood = parts.filter(Boolean).join('; ') || 'nothing'
  const out = (reason: string) => ({ reason, understood })
  const extra = (action: Set<string>) => f.rest.filter((_, k) => !action.has(rest[k]) && !ASSIGN.test(rest[k]))

  const tw = words(text.replace(PHONE, ' '))
  if (tw.some((w) => WORKER_VERBS.has(w)) && tw.some((w) => /^(?:ו?ה?|ל)עובד(?:ת|ים|ות)?$/.test(w))) {
    if ((text.match(PHONE) ?? []).length > 1) return out('new worker: more than one phone number (several workers?)')
    if (tw.some((w) => /^(?:ו?ה?עובדים|ו?ה?עובדות|העובד|העובדת|לעובד|לעובדת)$/.test(w))) return out('new worker: speaks of several workers or of one that exists')
    return out('new worker: the name is not one to three words in a row, or there is a date, kind, job type or a count of a certification')
  }
  if (said(L.sick.words, rest)) {
    if (f.workerIds.length > 1 || f.unsure.length > 1) return out('sick: more than one worker named')
    if (f.location || f.staffing.length || f.shiftKindId || f.description) return out('sick: the sentence also has a place, certification, job kind or job type')
    const more = extra(new Set(L.sick.words.flat()))
    if (more.length) return out(`sick: words not learned for sickness: ${q(more)}`)
    if (f.date && f.date < plus(now, 0)) return out('sick: the date is in the past')
    if (L.sick.needsDate && !f.date) return out('sick: no date said')
    return out('sick: not understood')
  }
  if (f.vehicle && words(text).some((w) => CAR_JOB.test(w))) return out('vehicle to a job that exists: needs a verb and a place or a day that match exactly one job, and no other words')
  if (words(text).some((w) => OTHER_JOB.test(w))) return out('job: speaks of a job that exists ("העבודה") or of several jobs: changing jobs is not learned yet')
  if (jobSaid(f, text, L)) {
    if (f.workerIds.length || f.unsure.length) {
      const ws = words(text)
      if (!f.date) return out('job: names a worker but has no day (a worker goes only into a dated job)')
      if (ws.some((w) => NOT_CREW.test(w))) return out('job: names a worker with "not", "without" or "instead of"')
      if (f.staffing.length && !ws.some((w) => /^ו?עוד$/.test(w))) return out('job: names a worker and a count without "עוד" (is he one of them?)')
    }
    const more = f.rest.filter((w, k) => !isJobWord(w, rest[k], L))
    if (f.description && more.length) return out(`job: words besides the known job type: ${q(more)}`)
    if (more.some((w) => NOT_DESCRIPTION.test(w) || NOT_DESCRIPTION.test(bare(w)))) return out(`job: a question or another action in it: ${q(more)}`)
    if (more.some((w) => /^\d+$/.test(w))) return out(`job: a number not tied to a known certification or place: ${q(more)}`)
    return out(`job: unknown words not standing together: ${q(more)}`)
  }
  const learnedAs = `job (built-in verbs + ${L.job.words.length} examples), sick (${L.sick.words.length} phrasings)`
  return out(`no learned action matches (learned: ${learnedAs})`)
}

// ---- How many turns were free this month (shown on the assistant screen, kept on this device) ----

const USAGE_KEY = 'assistant.usage'
export interface Usage {
  month: string
  free: number
  paid: number
}

export function usage(now = new Date()): Usage {
  const month = iso(now).slice(0, 7)
  try {
    const u = JSON.parse(localStorage.getItem(USAGE_KEY) ?? 'null') as Usage | null
    if (u && u.month === month) return u
  } catch {
    // no storage
  }
  return { month, free: 0, paid: 0 }
}

export function countTurn(kind: 'free' | 'paid', now = new Date()): Usage {
  const u = usage(now)
  const next = { ...u, [kind]: u[kind] + 1 }
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(next))
  } catch {
    // no storage: counts until reload
  }
  return next
}

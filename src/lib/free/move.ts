import { type AppData, normalizeProposal } from '../assistant'
import { isWaiting } from '../shifts'
import { DAYS, OTHER_JOB, FILLER, plus, words, dayText, MOVE } from './words'
import type { Learned, Local } from './types'
import { find } from './find'

// ---- Templates, layer 2: move a job that exists (the log, 2026-11-30; built in) ----
//
// "את העבודה של מחר באילת תעביר למחרתיים", "תזיז את העבודה בערד ליום חמישי". The day after the verb,
// said with ל, is where it goes; the rest names the one job (its place, day, kind). Anything more, or a
// job that is not exactly one, goes to Claude (or "not found", free).

// Words of the request itself, with no value in them.
const MOVE_OK = /^(?:את|ה?עבודה|של|ה|לי|גם|בבקשה|אותה|ש|שיש|שקבועה|הקבועה|המתוכננת|שתוכננה)$/

export function moveJob(text: string, d: AppData, L: Learned, now: Date): Local {
  const ws = words(text)
  const verbs = ws.flatMap((w, i) => (MOVE.test(w) ? [i] : []))
  if (verbs.length !== 1 || !ws.some((w) => OTHER_JOB.test(w))) return null
  const v = verbs[0]
  // Where it goes: a run after the verb, said with ל, that is a day and nothing else.
  let target: { at: number; n: number; date: string } | null = null
  for (let t = v + 1; t < ws.length && !target; t++) {
    if (!/^ל-?(?=.)/.test(ws[t])) continue
    for (let n = 1; n <= 3 && t + n <= ws.length; n++) {
      const said = [ws[t].replace(/^ל-?/, ''), ...ws.slice(t + 1, t + n)]
      // "ליום חמישי" -> "יום חמישי"; "לרביעי" -> "ברביעי" so a bare day name reads as a day.
      if (said.length === 1 && DAYS.includes(said[0])) said[0] = `ב${said[0]}`
      const f = find(said.join(' '), d, L.aliases, now, L.protect, true)
      if (f.date && !f.rest.length && !f.location && !f.shiftKindId && !f.staffing.length && !f.workerIds.length) {
        target = { at: t, n, date: f.date }
        break
      }
    }
  }
  if (!target) return null
  const source = ws.filter((_, i) => i !== v && (i < target!.at || i >= target!.at + target!.n))
  const f = find(source.join(' '), d, L.aliases, now, L.protect, true)
  if (f.workerIds.length || f.unsure.length || f.staffing.length || f.vehicle) return null
  if (!f.rest.every((w) => MOVE_OK.test(w) || FILLER.has(w))) return null
  if (!f.location && !f.date && !f.description) return null // which job: Claude knows the conversation
  const today = plus(now, 0)
  const fits = (r: { location: string; jobDescription: string; shiftDefinitionId?: string }) =>
    (!f.location || r.location === f.location) && (!f.shiftKindId || r.shiftDefinitionId === f.shiftKindId) && (!f.description || r.jobDescription.includes(f.description))
  const jobs = [
    ...d.shifts.filter((s) => !s.closure && !s.urgent && s.date >= today && (!f.date || s.date === f.date) && fits(s)),
    ...(f.date ? [] : d.pendingJobs.filter((j) => isWaiting(j, d.shifts) && fits(j))),
  ]
  const what = [f.location ? `ב${f.location}` : '', f.description ?? '', f.date ? dayText(f.date, now) : ''].filter(Boolean).join(' ')
  if (!jobs.length) return { kind: 'say', text: `לא מצאתי עבודה ${what}. אפשר לומר שוב עם המקום והיום של העבודה.` }
  if (jobs.length > 1) return null
  const job = jobs[0]
  const where = job.location || job.jobDescription.split('\n')[0].replace(/^\d+\.\s*/, '')
  const old = 'date' in job ? job.date : ''
  if (old === target.date) return { kind: 'say', text: `העבודה ב${where} כבר ${dayText(old, now)}.` }
  if (target.date < today) return null
  const crew = 'crew' in job && job.crew.length ? ' העובדים עוברים איתה.' : ''
  const summary = old
    ? `את העבודה ב${where} ${dayText(old, now)} אעביר ל${dayText(target.date, now).replace(/^ב/, '')}.${crew} לאשר, או שיש עוד תיקון?`
    : `את העבודה ב${where} שמחכה לשיבוץ אכניס ליומן ${dayText(target.date, now)}. לאשר, או שיש עוד תיקון?`
  return {
    kind: 'propose',
    proposal: { ...normalizeProposal({}), summary, editJobs: [{ id: job.id, date: target.date, shiftKindId: '', location: '', jobDescription: '', staffing: [], autoAssign: false }] },
  }
}

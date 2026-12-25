import { type AppData, normalizeProposal } from '../assistant'
import { shiftGaps } from '../gaps'
import { asTaskList } from '../taskList'
import { sortShifts } from '../shifts'
import type { ShiftRecord } from '../../types/models'
import { clean, dayText, plus, words } from './words'
import type { Learned, Local, PendingFill } from './types'
import { find } from './find'

// ---- "תשלים חוסרים" (the owner, 2026-12-25; the calendar's "חוסרים ביומן" button lists the same jobs) ----
//
// One command for the open jobs from today on: first the jobs with places still empty get one proposal
// that assigns people automatically (the same planner as "שבץ", read back once, אשר/תקן as always);
// then, jobs with no place or no description: Shali asks about them one by one, and each answer is its
// own read-back. After the assignment is confirmed the manager says the command again to go on.
// Free: nothing here goes to Claude, and nothing is saved without the manager's yes.

const VERBS = new Set(['תשלים', 'תשלימי', 'השלם', 'השלימי', 'תמלא', 'תמלאי', 'מלא', 'תתקן', 'תתקני', 'תקן', 'תטפל', 'תטפלי', 'טפל', 'תסדר', 'תסדרי', 'סדר', 'תסגור', 'תסגרי'])
const OBJECT = /^(?:ב|ל)?ה?(?:חוסרים|חסרים)(?: ביומן)?$/
export const FILL_SKIP = /^(?:דלג|דלגי|תדלג|תדלגי|לא יודע|לא יודעת|אחר כך|עזוב|עזבי|הבא|הבאה)$/

const open = (d: AppData, today: string) => sortShifts(d.shifts.filter((r) => !r.closure && r.date >= today), d.shiftDefinitions)
const lacksPlace = (r: ShiftRecord) => !r.location.trim()
const lacksText = (r: ShiftRecord) => !r.jobDescription.trim()
const noDetails = (r: ShiftRecord) => lacksPlace(r) || lacksText(r)
const label = (r: ShiftRecord, now: Date) => `${r.location.trim() ? `ב${r.location.trim()} ` : ''}${dayText(r.date, now)}`

/** The next question about a job with missing details, from the jobs still waiting in `ids` (in order). */
function nextQuestion(ids: string[], d: AppData, now: Date, lead = ''): Local {
  const left = ids.filter((id) => {
    const r = d.shifts.find((x) => x.id === id)
    return r && !r.closure && noDetails(r)
  })
  if (!left.length) return { kind: 'say', text: `${lead}אין עוד עבודות עם פרטים חסרים.`.trim() }
  const r = d.shifts.find((x) => x.id === left[0])!
  const ask = lacksPlace(r) ? 'חסר מיקום. איפה העבודה?' : 'חסר תיאור. מה עושים שם?'
  return { kind: 'fill', question: `${lead}בעבודה ${label(r, now)} ${ask} אפשר לומר "דלג".`, pending: { ids: left } }
}

export function fillGaps(text: string, d: AppData, now: Date): Local {
  const ws = words(text)
  if (ws.length < 2 || ws.length > 5 || !VERBS.has(ws[0])) return null
  if (!OBJECT.test(ws.slice(1).filter((w) => w !== 'לי' && w !== 'את').join(' '))) return null
  const today = plus(now, 0)
  const ctx = { workers: d.workers, records: d.shifts, defs: d.shiftDefinitions, certifications: d.certifications }
  const jobs = open(d, today)
  const unfilled = jobs.filter((r) => shiftGaps(r, ctx).missing.length > 0)
  const details = jobs.filter(noDetails)
  if (!unfilled.length && !details.length) return { kind: 'say', text: 'אין חוסרים: כל העבודות הפתוחות מאוישות ועם כל הפרטים.' }
  if (!unfilled.length) return nextQuestion(details.map((r) => r.id), d, now, `יש ${details.length === 1 ? 'עבודה אחת' : `${details.length} עבודות`} עם פרטים חסרים. `)
  const list = unfilled.length <= 3 ? `: ${unfilled.map((r) => label(r, now)).join(', ')}` : ''
  const after = details.length
    ? ` אחרי האישור תגיד שוב "תשלים חוסרים", ואשאל על הפרטים החסרים ב${details.length === 1 ? 'עבודה אחת' : `${details.length} עבודות`}.`
    : ''
  const summary = `אשבץ עובדים ב${unfilled.length === 1 ? 'עבודה אחת' : `${unfilled.length} עבודות`}${list}.${after} לאשר, או שיש עוד תיקון?`
  return {
    kind: 'propose',
    proposal: {
      ...normalizeProposal({}),
      summary,
      editJobs: unfilled.map((r) => ({ id: r.id, date: '', shiftKindId: '', location: '', jobDescription: '', staffing: [], autoAssign: true })),
    },
  }
}

/** The answer to a question about a job's missing detail: one proposal for that job, or the next question after "דלג". */
export function continueFill(text: string, p: PendingFill, d: AppData, L: Learned, now: Date): Local {
  const said = clean(text)
  if (!said) return null
  if (FILL_SKIP.test(said)) return nextQuestion(p.ids.slice(1), d, now)
  const r = d.shifts.find((x) => x.id === p.ids[0])
  if (!r) return null
  const f = find(text, d, L.aliases, now, L.protect)
  if (f.workerIds.length || f.unsure.length || f.date || f.staffing.length || f.vehicle) return null // more than the answer: Claude
  const edit = { id: r.id, date: '', shiftKindId: '', location: '', jobDescription: '', staffing: [] as never[], autoAssign: false }
  let summary: string
  if (lacksPlace(r)) {
    const place = f.location || said.replace(/^ב(?=\S)/, '')
    edit.location = place
    summary = `בעבודה ${dayText(r.date, now)} אוסיף מיקום: ${place}. לאשר, או שיש עוד תיקון?`
  } else {
    const desc = asTaskList(f.description ?? said)
    edit.jobDescription = desc
    summary = `בעבודה ${label(r, now)} אוסיף תיאור: ${desc.replace(/\n/g, ', ')}. לאשר, או שיש עוד תיקון?`
  }
  return { kind: 'propose', proposal: { ...normalizeProposal({}), summary, editJobs: [edit] } }
}

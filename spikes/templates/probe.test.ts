import { describe, it } from 'vitest'
import { exampleAction, handleFree, learn, whyNotFree } from '../../src/lib/freeCommands'
import { normalizeProposal, type AppData } from '../../src/lib/assistant'
import type { AssistantExample, Worker } from '../../src/types/models'
import { normalize } from './normalize'

const NOW = new Date('2026-11-30T10:00:00') // Monday: מחר = 12-01, מחרתיים = 12-02
const w = (id: string, f: string, l: string, c: string[]): Worker => ({ id, firstName: f, lastName: l, certificationIds: c, constraints: [] })
const d: AppData = {
  certifications: [{ id: 'r1', name: 'טפסן' }, { id: 'r2', name: 'רתך' }, { id: 'r4', name: 'טכנאי מצלמות' }, { id: 'r5', name: 'טכנאי תורן' }],
  workers: [w('w1', 'יוסי', "תורג'מן", ['r1']), w('w2', 'יוסי', 'קרימי', ['r1']), w('w3', 'אלי', 'אלפסי', ['r1']), w('w4', 'אלי', 'שרבי', ['r1']), w('w5', 'חגי', 'מלכה', ['r1']), w('w6', 'מנחם', 'כהן', ['r2']), w('w7', 'שלומי', 'הלל', ['r1']), w('w8', 'דניאל', 'כהן', ['r4']), w('w9', 'יניב', 'ביטון', ['r1']), w('w10', 'דולי', 'לוי', ['r1'])],
  shiftDefinitions: [
    { id: 's1', name: 'יום', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00' },
    { id: 's2', name: 'לילה', requiredCertificationIds: [], startTime: '19:00', endTime: '16:00', endsNextDay: true },
  ],
  shifts: [], pendingJobs: [],
  places: ['ערד', 'אילת', 'חולון', 'נהריה', 'בת ים', 'נהלל'].map((name, i) => ({ id: 'p' + i, name })),
  jobTypes: [{ id: 'j1', name: 'החלפת אנטנה' }, { id: 'j2', name: 'החלפת מצלמה' }],
  workKinds: [], postponeReasons: [], assistantNotes: [], departments: [], assistantExamples: [], vehicles: [],
}
const ex = (said: string, p: Parameters<typeof normalizeProposal>[0]): AssistantExample => ({ id: said, said, did: '', createdAt: '2026-11-20T09:00:00.000Z', action: exampleAction(normalizeProposal(p), [said]) })
d.assistantExamples = [
  ex('תפתח עבודה מחר לילה באילת החלפת אנטנה שני מטפסים', { jobs: [{ date: '2026-11-21', shiftKindId: 's2', location: 'אילת', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 2 }] }] }),
]
const L = learn(d.assistantExamples, d)

const S: string[] = (process.env.SENTENCES ?? '').split('\n').filter(Boolean)
describe('probe', () => { it('prints', () => {
  for (const s of S) {
    const before = handleFree(s, d, L, NOW)
    const n = normalize(s, d, L, NOW)
    const show = (r: any) => !r ? 'CLAUDE' : r.kind === 'propose' ? 'FREE ' + (r.proposal.jobs[0] ? JSON.stringify((({ date, shiftKindId, location, jobDescription, staffing, autoAssign }) => ({ date, shiftKindId, location, jobDescription, staffing: staffing.map((x: any) => x.count + ':' + (x.certificationIds?.[0] ?? '')), autoAssign }))(r.proposal.jobs[0])) : r.proposal.summary?.slice(0, 90)) : r.kind === 'ask' ? 'ASK ' + r.question + ' ' + JSON.stringify(r.pending?.job ?? '') : r.kind + ' ' + (r.text ?? '').slice(0, 80)
    let after: string
    if ('claude' in n) after = 'CLAUDE (' + n.claude + ')'
    else { const r = handleFree(n.text, d, L, NOW); after = show(r) + (n.startTime ? ' time=' + n.startTime : '') + (n.notes.length ? ' ' + n.notes.join('; ') : '') + (r ? '' : ' [' + whyNotFree(n.text, d, L, NOW).reason.slice(0, 80) + '] <' + n.text + '>') }
    console.log('\n# ' + s + '\n  before: ' + show(before) + '\n  after:  ' + after)
  }
}) })

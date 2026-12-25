import { describe, expect, it } from 'vitest'
import { continueFill, handleFree, learn, type Local } from '../freeCommands'
import type { AppData } from '../assistant'
import type { ShiftRecord } from '../../types/models'

const NOW = new Date('2026-11-07T10:00:00') // Saturday
const shift = (id: string, date: string, location: string, jobDescription: string, crew: string[], slots = 1): ShiftRecord => ({
  id,
  date,
  shiftDefinitionId: 's1',
  location,
  jobDescription,
  crew: crew.map((workerId) => ({ workerId })),
  staffing: Array.from({ length: slots }, () => ({})),
})
const base = (shifts: ShiftRecord[]): AppData => ({
  certifications: [],
  workers: [{ id: 'w1', firstName: 'דני', lastName: 'לוי', certificationIds: [], constraints: [] }],
  shiftDefinitions: [{ id: 's1', name: 'יום', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00' }],
  shifts,
  pendingJobs: [],
  places: [],
  jobTypes: [],
  workKinds: [],
  postponeReasons: [],
  assistantNotes: [],
  departments: [],
  assistantExamples: [],
  vehicles: [],
})
const run = (said: string, d: AppData) => handleFree(said, d, learn(d.assistantExamples, d), NOW)

describe('"תשלים חוסרים"', () => {
  const d = base([shift('a', '2026-11-09', 'ערד', 'תחזוקה', []), shift('b', '2026-11-10', 'אילת', '', ['w1']), shift('c', '2026-11-05', '', '', [])])

  it('proposes one automatic assignment for every open job with an empty place, and mentions the details', () => {
    for (const said of ['תשלים חוסרים', 'תתקן חוסרים', 'תטפל בחוסרים', 'תשלים את החוסרים', 'תמלא חסרים']) {
      const r = run(said, d)
      expect(r?.kind, said).toBe('propose')
      if (r?.kind === 'propose') {
        expect(r.proposal.editJobs).toEqual([expect.objectContaining({ id: 'a', autoAssign: true })])
        expect(r.proposal.summary).toContain('אחרי האישור')
        expect(r.proposal.summary).toContain('עבודה אחת')
      }
    }
  })

  it('asks about the first job with missing details when everything is staffed, and a past job is left alone', () => {
    const e = base([shift('b', '2026-11-10', 'אילת', '', ['w1']), shift('c', '2026-11-05', '', '', [])])
    const r = run('תשלים חוסרים', e)
    expect(r).toMatchObject({ kind: 'fill', pending: { ids: ['b'] } })
    expect(r?.kind === 'fill' && r.question).toContain('חסר תיאור')
  })

  it('turns the answer into a read-back for that job, and "דלג" moves to the next one', () => {
    const e = base([shift('b', '2026-11-10', '', 'x', ['w1']), shift('f', '2026-11-11', 'ערד', '', ['w1'])])
    const q = run('תשלים חוסרים', e) as Extract<Local, { kind: 'fill' }>
    expect(q.pending.ids).toEqual(['b', 'f'])
    const L = learn([], e)
    const ans = continueFill('בדימונה', q.pending, e, L, NOW)
    expect(ans).toMatchObject({ kind: 'propose' })
    expect(ans?.kind === 'propose' && ans.proposal.editJobs[0]).toMatchObject({ id: 'b', location: 'דימונה' })
    const skip = continueFill('דלג', q.pending, e, L, NOW)
    expect(skip).toMatchObject({ kind: 'fill', pending: { ids: ['f'] } })
    expect(continueFill('דלג', (skip as Extract<Local, { kind: 'fill' }>).pending, e, L, NOW)).toMatchObject({ kind: 'say' })
  })

  it('says there is nothing to fill, and leaves other sentences alone', () => {
    const e = base([shift('a', '2026-11-09', 'ערד', 'תחזוקה', ['w1'])])
    expect(run('תשלים חוסרים', e)).toMatchObject({ kind: 'say' })
    expect(run('תשלים עבודה', e)).not.toMatchObject({ kind: 'say', text: expect.stringContaining('אין חוסרים') })
  })
})

import { describe, expect, it } from 'vitest'
import { applyProposal, normalizeProposal, returnChoice, proposalConflicts, proposalDangers, proposalErrors, summaryWithConflicts, type AppData, type Proposal } from './assistant'
import { NO_EDITS, type EditJob, type Edits } from './assistantEdits'
import type { Worker } from '../types/models'

const worker = (id: string, firstName: string, roleIds: string[], extra: Partial<Worker> = {}): Worker => ({ id, firstName, lastName: 'כהן', constraints: [], ...extra, certificationIds: [...roleIds, ...(extra.certificationIds ?? [])] })

const data = (): AppData => ({
  certifications: [{ id: 'climb', name: 'טפסן' }, { id: 'el', name: 'חשמלאי' }, { id: 'h40', name: 'גובה 40' }],
  workers: [worker('w1', 'דני', ['climb']), worker('w2', 'יוסי', ['climb']), worker('w3', 'אבי', ['el']), worker('w4', 'עזב', ['climb'], { status: 'inactive' })],
  shiftDefinitions: [
    { id: 'day', name: 'יום', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00' },
    { id: 'night', name: 'לילה', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00', endsNextDay: true },
  ],
  shifts: [
    { id: 's1', date: '2026-11-09', shiftDefinitionId: 'day', location: 'דימונה', jobDescription: 'חשמל', crew: [{ workerId: 'w1' }], staffing: [{ certificationIds: ['climb'] }] },
    { id: 's2', date: '2026-11-10', shiftDefinitionId: 'night', location: 'ערד', jobDescription: 'אנטנה', crew: [{ workerId: 'w2' }], staffing: [{ certificationIds: ['climb'] }] },
  ],
  pendingJobs: [{ id: 'p1', location: 'אילת', jobDescription: 'מצלמה', staffing: [{ certificationIds: ['climb'] }], reasonIds: [], createdAt: '2026-11-01T00:00:00Z' }],
  places: [],
  jobTypes: [],
  workKinds: [],
  postponeReasons: [],
  assistantNotes: [],
  departments: [],
  assistantExamples: [],
  vehicles: [],
})

const NOW = new Date('2026-11-06T20:00:00')
const p = (e: Partial<Edits>): Proposal => ({ summary: '', jobs: [], assignShiftIds: [], workers: [], listItems: [], rememberNotes: [], lessons: [], forgetNoteIds: [], ...NO_EDITS, ...e })
const edit = (over: Partial<EditJob>): EditJob => ({ id: 's1', date: '', shiftKindId: '', location: '', jobDescription: '', staffing: [], autoAssign: false, vehicleId: '', lodgingPlace: '', lodgingApproved: '', ...over })

describe('editing the lodging of a job', () => {
  const lodgingData = (): AppData => {
    const d = data()
    d.shiftDefinitions = [...d.shiftDefinitions, { id: 'plus', name: 'לינה', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00', endsNextDay: true, thenJob: true }]
    d.shifts = [...d.shifts, { id: 's3', date: '2026-11-15', shiftDefinitionId: 'plus', location: 'אילת', jobDescription: 'סקר', crew: [], staffing: [{}] }]
    return d
  }
  const lodging = (over: Partial<EditJob>) => edit({ id: 's3', ...over })

  it('sets the place and confirms it, and says only that', () => {
    const r = applyProposal(p({ editJobs: [lodging({ lodgingPlace: 'מלון דן', lodgingApproved: 'yes' })] }), lodgingData(), NOW)
    expect(r.data.shifts.find((s) => s.id === 's3')?.lodging).toEqual({ place: 'מלון דן', approved: true })
    expect(r.report).toEqual(['עדכנתי את הלינה בעבודה באילת: מלון דן, אושרה'])
  })

  it('keeps the place when only the state changes, and clears it with "none"', () => {
    const d = lodgingData()
    d.shifts = d.shifts.map((s) => (s.id === 's3' ? { ...s, lodging: { place: 'מלון דן', approved: true } } : s))
    const back = applyProposal(p({ editJobs: [lodging({ lodgingApproved: 'no' })] }), d, NOW).data
    expect(back.shifts.find((s) => s.id === 's3')?.lodging).toEqual({ place: 'מלון דן', approved: false })
    const cleared = applyProposal(p({ editJobs: [lodging({ lodgingPlace: 'none', lodgingApproved: 'no' })] }), d, NOW).data
    expect(cleared.shifts.find((s) => s.id === 's3')?.lodging).toBeUndefined()
  })

  it('refuses a lodging change on a job that is not a lodging job', () => {
    const r = applyProposal(p({ editJobs: [edit({ lodgingApproved: 'yes' })] }), data(), NOW)
    expect(r.errors.join(' ')).toContain('לינה רק בעבודה מתבנית')
  })

  it('drops the lodging when the job type is changed away from lodging', () => {
    const d = lodgingData()
    d.shifts = d.shifts.map((s) => (s.id === 's3' ? { ...s, lodging: { place: 'מלון דן', approved: true } } : s))
    const out = applyProposal(p({ editJobs: [lodging({ shiftKindId: 'day' })] }), d, NOW).data
    expect(out.shifts.find((s) => s.id === 's3')?.lodging).toBeUndefined()
  })
})

describe('editing jobs', () => {
  it('moves a job and changes only what was said', () => {
    const out = applyProposal(p({ editJobs: [edit({ date: '2026-11-11', jobDescription: 'חיבור חשמל' })] }), data(), NOW).data
    expect(out.shifts.find((s) => s.id === 's1')).toMatchObject({ date: '2026-11-11', location: 'דימונה', jobDescription: 'חיבור חשמל', crew: [{ workerId: 'w1' }] })
  })

  it('a job moved onto a day its worker is sick: the manager is asked, and the yes ends the sickness', () => {
    const d = data()
    d.workers[0] = { ...d.workers[0], status: 'sick', sickUntil: '2026-11-12' }
    const proposal = p({ editJobs: [edit({ date: '2026-11-11' })] })
    expect(proposalConflicts(proposal, d)).toEqual(['דני רשום במחלה עד 12.11. הוא כבר לא במחלה? אם תאשר, אשבץ אותו ואעדכן את הסטטוס שלו'])
    const out = applyProposal(proposal, d, NOW)
    expect(out.data.workers[0]).toMatchObject({ status: 'active', sickUntil: undefined })
    expect(out.data.shifts.find((s) => s.id === 's1')?.crew).toEqual([{ workerId: 'w1' }])
    expect(out.report).toContain('עדכנתי שדני כבר לא במחלה')
  })

  it('back in the middle of a vacation: asked whether only for this job or cancelled, and saved by the answer', () => {
    const d = data()
    d.workers[0].constraints = [{ id: 'c', when: 'dates', from: '2026-11-05', to: '2026-11-14', kind: 'vacation' }]
    const proposal = p({ editJobs: [edit({ date: '2026-11-12' })] })
    const asked = applyProposal(proposal, d, NOW)
    expect(asked.asksReturn).toBe(true)
    expect(asked.conflicts).toEqual(['דני רשום בחופש 5.11 עד 14.11'])
    expect(applyProposal({ ...proposal, absenceReturn: 'job' }, d, NOW).data.workers[0].constraints).toMatchObject([
      { id: 'c', from: '2026-11-05', to: '2026-11-11' },
      { from: '2026-11-13', to: '2026-11-14' },
    ])
    const all = applyProposal({ ...proposal, absenceReturn: 'all' }, d, NOW)
    expect(all.data.workers[0].constraints).toMatchObject([{ id: 'c', from: '2026-11-05', to: '2026-11-05' }]) // days before today stay
    expect(all.report).toContain('עדכנתי שדני כבר לא בחופש')
  })

  it('just after midnight the vacation is cut from the manager own day, not the UTC one (bug, 2026-11-24)', () => {
    const d = data()
    d.workers[0].constraints = [{ id: 'c', when: 'dates', from: '2026-11-05', to: '2026-11-14', kind: 'vacation' }]
    const proposal = { ...p({ editJobs: [edit({ date: '2026-11-12' })] }), absenceReturn: 'all' as const }
    const afterMidnight = new Date(2026, 10, 7, 0, 30) // 7.11 00:30 on the manager's clock
    expect(applyProposal(proposal, d, afterMidnight).data.workers[0].constraints).toMatchObject([{ id: 'c', from: '2026-11-05', to: '2026-11-06' }])
  })

  it('a vacation and a plain constraint over the same days: both asked about and both cut (bug, 2026-11-11)', () => {
    const d = data()
    d.workers[1].constraints = [
      { id: 'a', when: 'dates', from: '2026-11-06', to: '2026-11-25' },
      { id: 'b', when: 'dates', from: '2026-11-12', to: '2026-11-25', kind: 'vacation' },
    ]
    const proposal = p({ editJobs: [edit({ id: 's2', date: '2026-11-11' })] }) // a night job: 11.11 and 12.11
    expect(applyProposal(proposal, d, NOW).conflicts).toEqual(['יוסי רשום לא זמין 6.11 עד 25.11', 'יוסי רשום בחופש 12.11 עד 25.11'])
    expect(applyProposal({ ...proposal, absenceReturn: 'job' }, d, NOW).data.workers[1].constraints).toMatchObject([
      { id: 'a', from: '2026-11-06', to: '2026-11-10' },
      { from: '2026-11-13', to: '2026-11-25' },
      { id: 'b', from: '2026-11-13', to: '2026-11-25', kind: 'vacation' },
    ])
    expect(applyProposal({ ...proposal, absenceReturn: 'all' }, d, NOW).data.workers[1].constraints).toEqual([])
  })

  it('an absence of only the job days asks a plain yes; a weekly one is only said', () => {
    const proposal = p({ editJobs: [edit({ date: '2026-11-12' })] })
    const plain = data()
    plain.workers[0].constraints = [{ id: 'c', when: 'dates', from: '2026-11-12', to: '2026-11-12' }]
    expect(applyProposal(proposal, plain, NOW).asksReturn).toBe(false)
    expect(proposalConflicts(proposal, plain)).toEqual(['דני רשום לא זמין ב-12.11. הוא כבר זמין? אם תאשר, אשבץ אותו ואעדכן את הסטטוס שלו'])
    expect(applyProposal(proposal, plain, NOW).data.workers[0].constraints).toEqual([])
    const weekly = data()
    weekly.workers[0].constraints = [{ id: 'c', when: 'weekdays', weekdays: [4] }] // Thursday 12.11
    expect(proposalConflicts(proposal, weekly)).toEqual([])
    const out = applyProposal(proposal, weekly, NOW)
    expect(out.report).toContain('שים לב, דני: לא זמין בימי חמישי.')
    expect(out.data.workers[0].constraints).toHaveLength(1)
  })

  it('the answer to "only this job or cancelled", said in Hebrew', () => {
    expect(returnChoice('רק לעבודה הזו')).toBe('job')
    expect(returnChoice('רק להיום')).toBe('job')
    expect(returnChoice('בוטל לגמרי')).toBe('all')
    expect(returnChoice('החופשה בוטלה')).toBe('all')
    expect(returnChoice('תוריד אותו')).toBeNull()
  })

  it('a waiting job with a date goes into the calendar and is marked scheduled', () => {
    const r = applyProposal(p({ editJobs: [edit({ id: 'p1', date: '2026-11-12', autoAssign: true })] }), data(), NOW)
    const created = r.data.shifts.find((s) => s.location === 'אילת')!
    expect(created).toMatchObject({ date: '2026-11-12', fromJobId: 'p1' })
    expect(r.data.pendingJobs[0].scheduledShiftId).toBe(created.id)
    expect(created.crew).toHaveLength(1) // auto-assigned
  })

  it('moving a job onto a day its worker already works: the manager hears it, and the yes moves him', () => {
    const d = data()
    d.shifts[1].crew = [{ workerId: 'w1' }]
    const proposal = p({ editJobs: [edit({ date: '2026-11-10' })] })
    expect(proposalErrors(proposal, d)).toEqual([])
    expect(proposalConflicts(proposal, d)).toEqual(['דני כבר משובץ באותו זמן בערד (יום שלישי 10.11). אם תאשר, אעביר אותו לדימונה, ושם יישאר מקום ריק'])
    const out = applyProposal(proposal, d, NOW).data
    expect(out.shifts.find((s) => s.id === 's2')?.crew).toEqual([])
    expect(out.shifts.find((s) => s.id === 's1')?.crew.map((c) => c.workerId)).toEqual(['w1'])
  })

  it('the same worker in two jobs of one proposal at the same time is refused', () => {
    const d = data()
    d.shifts[1].date = '2026-11-09'
    const both = p({ setCrews: [{ shiftId: 's1', crew: [{ workerId: 'w2' }] }, { shiftId: 's2', crew: [{ workerId: 'w2' }] }] })
    expect(proposalErrors(both, d).join()).toContain('יוסי כהן כבר בעבודה')
  })

  it('a closed job is never emptied', () => {
    const d = data()
    d.shifts[1] = { ...d.shifts[1], date: '2026-11-09', crew: [{ workerId: 'w2' }], closure: { outcome: 'done', reasonIds: [], closedAt: '' } }
    expect(proposalErrors(p({ setCrews: [{ shiftId: 's1', crew: [{ workerId: 'w2' }] }] }), d).join()).toContain('יוסי כהן כבר בעבודה')
  })
})

describe('setting a crew', () => {
  it('puts the named workers in, and keeps the replaced one in the history', () => {
    const out = applyProposal(p({ setCrews: [{ shiftId: 's1', crew: [{ workerId: 'w3' }] }] }), data(), NOW).data
    const s1 = out.shifts.find((s) => s.id === 's1')!
    expect(s1.crew).toEqual([{ workerId: 'w3' }])
    expect(s1.swaps).toEqual([{ at: NOW.toISOString(), outId: 'w1', inId: 'w3' }])
  })

  it('refuses an inactive worker; a busy one is a move to confirm', () => {
    const errs = proposalErrors(p({ setCrews: [{ shiftId: 's1', crew: [{ workerId: 'w3' }, { workerId: 'w4' }] }] }), data())
    expect(errs).toEqual(['עזב כהן לא פעיל'])
    // Yossi is on the Arad night of 10.11; the 9.11 day job is free. A night starting 9.11 clashes;
    // one that started 8.11 would not (a day job the morning after a night is allowed).
    const d = data()
    d.shifts[1].date = '2026-11-09'
    expect(proposalConflicts(p({ setCrews: [{ shiftId: 's1', crew: [{ workerId: 'w2' }] }] }), d)).toHaveLength(1)
  })
})

describe('closing and deleting', () => {
  it('closes a night job as postponed: it waits in "לשיבוץ"', () => {
    const out = applyProposal(p({ closeJobs: [{ shiftId: 's2', outcome: 'postponed', note: 'גשם' }] }), data(), NOW).data
    expect(out.shifts.find((s) => s.id === 's2')?.closure).toMatchObject({ outcome: 'postponed', note: 'גשם' })
    expect(out.pendingJobs.find((j) => j.fromShiftId === 's2')).toMatchObject({ location: 'ערד', outcome: 'postponed' })
  })

  it('closes a day job too; cancelled leaves nothing waiting', () => {
    expect(proposalErrors(p({ closeJobs: [{ shiftId: 's1', outcome: 'done', note: '' }] }), data())).toEqual([])
    const out = applyProposal(p({ closeJobs: [{ shiftId: 's2', outcome: 'cancelled', note: 'הלקוח ביטל' }] }), data(), NOW)
    expect(out.data.shifts.find((s) => s.id === 's2')?.closure).toMatchObject({ outcome: 'cancelled', note: 'הלקוח ביטל', reasonIds: [] })
    expect(out.data.pendingJobs.find((j) => j.fromShiftId === 's2')).toBeUndefined()
  })

  it('deletes from the calendar or the waiting list', () => {
    const out = applyProposal(p({ deleteJobIds: ['s1', 'p1'] }), data(), NOW).data
    expect(out.shifts.map((s) => s.id)).toEqual(['s2'])
    expect(out.pendingJobs).toEqual([])
  })
})

describe('workers', () => {
  const ew = { workerId: 'w1', mobilePhone: '', addCertificationIds: [], removeCertificationIds: [], status: '' as const, sickUntil: '' }

  it('adds a certification, sets sick', () => {
    const out = applyProposal(p({ editWorkers: [{ ...ew, addCertificationIds: ['h40'], status: 'sick', sickUntil: '2026-11-12' }] }), data(), NOW).data
    expect(out.workers[0]).toMatchObject({ certificationIds: ['climb', 'h40'], status: 'sick', sickUntil: '2026-11-12' })
  })

  it('changes the other card fields, writes personal details, sets expiry and stars, drops a constraint', () => {
    const d = data()
    d.workers[0] = { ...d.workers[0], notes: 'ישן', certRatings: { climb: 2 }, certExpiry: { climb: '2026-12-01' }, constraints: [{ id: 'c1', when: 'dates', from: '2026-11-20', to: '2026-11-22' }, { id: 'c2', when: 'weekdays', weekdays: [5] }] }
    const out = applyProposal(
      p({ editWorkers: [{ ...ew, lastName: 'לוי', notes: 'ישן. גר בדימונה', birthDate: '1990-05-01', address: 'הרצל 1, ערד', emergencyPhone: '050-111-2222', emergencyName: 'אמא', certExpiry: [{ certificationId: 'climb', until: '' }, { certificationId: 'el', until: '2027-01-31' }], certStars: [{ certificationId: 'climb', stars: 4 }], removeConstraintIds: ['c1'] }] }),
      d,
      NOW,
    ).data.workers[0]
    expect(out).toMatchObject({ firstName: 'דני', lastName: 'לוי', notes: 'ישן. גר בדימונה', birthDate: '1990-05-01', address: 'הרצל 1, ערד', emergencyPhone1: '0501112222', emergencyName: 'אמא', certExpiry: { el: '2027-01-31' }, certRatings: { climb: 4 } })
    expect(out.constraints.map((c) => c.id)).toEqual(['c2'])
    expect(applyProposal(p({ editWorkers: [{ ...ew, notes: 'none' }] }), d, NOW).data.workers[0].notes).toBeUndefined()
    expect(proposalErrors(p({ editWorkers: [{ ...ew, certStars: [{ certificationId: 'climb', stars: 7 }], removeConstraintIds: ['zz'] }] }), d)).toEqual(['דני: כוכבים הם 1 עד 5', 'דני: אין אילוץ עם id "zz"'])
  })

  // The owner, 2026-11-28: "the department of X is Y" was saved as a note, as if there were no such field.
  it('sets, keeps and clears the department', () => {
    const d = data()
    d.departments = [{ id: 'dep1', name: 'תחזוקה' }]
    const set = applyProposal(p({ editWorkers: [{ ...ew, departmentId: 'dep1' }] }), d, NOW).data
    expect(set.workers[0].departmentId).toBe('dep1')
    expect(applyProposal(p({ editWorkers: [{ ...ew, mobilePhone: '0501234567' }] }), set, NOW).data.workers[0].departmentId).toBe('dep1')
    expect(applyProposal(p({ editWorkers: [{ ...ew, departmentId: 'none' }] }), set, NOW).data.workers[0].departmentId).toBeUndefined()
    expect(proposalErrors(p({ editWorkers: [{ ...ew, departmentId: 'nope' }] }), d)).toEqual(['דני: אין מחלקה עם id "nope"'])
  })

  it('sick needs a date; back to active clears it', () => {
    expect(proposalErrors(p({ editWorkers: [{ ...ew, status: 'sick' }] }), data())).toEqual(['דני: חולה עד איזה תאריך?'])
    const d = data()
    d.workers[0] = { ...d.workers[0], status: 'sick', sickUntil: '2026-11-12' }
    expect(applyProposal(p({ editWorkers: [{ ...ew, status: 'active' }] }), d, NOW).data.workers[0]).toMatchObject({ status: undefined, sickUntil: undefined })
  })

  it('adds a constraint', () => {
    const out = applyProposal(p({ addConstraints: [{ workerId: 'w2', from: '2026-11-15', to: '', nightsOnly: true, note: 'חתונה' }] }), data(), NOW).data
    expect(out.workers[1].constraints[0]).toMatchObject({ when: 'dates', from: '2026-11-15', to: '2026-11-15', nightsOnly: true, note: 'חתונה' })
  })

  it('"חולה ביום שלישי" (a day with the note מחלה) is saved as sickness at once, not a plain "לא זמין"', () => {
    const out = applyProposal(p({ addConstraints: [{ workerId: 'w2', from: '2026-11-10', to: '2026-11-10', nightsOnly: false, note: 'מחלה', kind: '' }] }), data(), NOW)
    expect(out.data.workers[1].constraints[0]).toMatchObject({ kind: 'sick', from: '2026-11-10', note: 'מחלה' })
    expect(out.report.join(' ')).toContain('במחלה')
    expect(normalizeProposal({ addConstraints: [{ workerId: 'w2', from: '2026-11-10', kind: 'sick' }] }).addConstraints[0].kind).toBe('sick')
  })
})

describe('normalizeProposal', () => {
  it('fills what a non-strict tool call left out, and drops wrong kinds', () => {
    const n = normalizeProposal({ summary: 'x', editJobs: [{ id: 's1', date: '2026-11-11' }], closeJobs: [{ shiftId: 's2', outcome: 'weird' }], listItems: [{ list: 'nope', name: 'a' }], jobs: 'bad' })
    expect(n.editJobs).toEqual([edit({ date: '2026-11-11' })])
    expect(n.closeJobs).toEqual([{ shiftId: 's2', outcome: 'done', note: '', reasonIds: [] }])
    expect(n.listItems).toEqual([])
    expect(n.jobs).toEqual([])
    expect(n.setCrews).toEqual([])
  })
})

describe('summaryWithConflicts', () => {
  it('says the move before the question', () =>
    expect(summaryWithConflicts('מזיז את דימונה לשלישי. לאשר, או שיש עוד תיקון?', ['דני כבר משובץ בערד'])).toBe('מזיז את דימונה לשלישי. שים לב: דני כבר משובץ בערד. לאשר, או שיש עוד תיקון?'))
  it('no conflicts: unchanged', () => expect(summaryWithConflicts('x', [])).toBe('x'))
})

describe('proposalDangers', () => {
  const ew = (over: Partial<Edits['editWorkers'][number]>) => ({ workerId: 'w1', mobilePhone: '', addCertificationIds: [], removeCertificationIds: [], status: '' as const, sickUntil: '', ...over })
  it('says every deletion from the proposal itself, with the day', () => {
    expect(proposalDangers(p({ deleteJobIds: ['s2', 'p1', 'nope'] }), data())).toEqual(['זה ימחק את העבודה בערד (יום שלישי 10.11)', 'זה ימחק את העבודה הממתינה באילת'])
  })
  it('says a worker made inactive and a certification taken away', () => {
    const out = proposalDangers(p({ editWorkers: [ew({ status: 'inactive', removeCertificationIds: ['climb', 'el'] })] }), data())
    expect(out).toEqual(['דני כהן יסומן כלא פעיל', 'זה יוריד לדני כהן את ההסמכה טפסן'])
  })
  it('nothing removed: nothing said', () => {
    expect(proposalDangers(p({ editJobs: [edit({ date: '2026-11-11' })], editWorkers: [ew({ status: 'sick' })] }), data())).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { claudePart, continueJob, continueWho, exampleAction, handleFree, knownResult, learn, pickedOption, sickPlan, splitFree, whyNotFree, type Local } from './freeCommands'
import { normalizeProposal, proposalErrors, type AppData } from './assistant'
import type { AssistantExample, ShiftRecord, Worker } from '../types/models'

const NOW = new Date('2026-11-07T10:00:00') // Saturday: ראשון = 11-08, שני = 11-09, שלישי = 11-10
const w = (id: string, firstName: string, lastName: string, roleIds: string[]): Worker => ({ id, firstName, lastName, certificationIds: roleIds, constraints: [] })
const shift = (id: string, date: string, location: string, crew: [string, string][], slots: string[]): ShiftRecord => ({
  id,
  date,
  shiftDefinitionId: 's1',
  location,
  jobDescription: 'תחזוקה',
  crew: crew.map(([workerId]) => ({ workerId })),
  staffing: slots.map((id) => (id === 'general' ? {} : { certificationIds: [id] })),
})

const base: AppData = {
  certifications: [{ id: 'r1', name: 'טפסן' }, { id: 'r2', name: 'חשמלאי' }, { id: 'r4', name: 'טכנאי מצלמות' }],
  workers: [w('w1', 'דני', 'לוי', ['r1']), w('w2', 'יוסי', 'כהן', ['r1']), w('w3', 'אלי', 'פרץ', ['r1']), w('w4', 'רון', 'מזרחי', ['r1']), w('w5', 'משה', "תורג'מן", ['r1']), w('w6', 'אבי', 'אלפסי', ['r1'])],
  shiftDefinitions: [
    { id: 's1', name: 'יום', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00' },
    { id: 's2', name: 'לילה', requiredCertificationIds: [], startTime: '07:00', endTime: '16:00', endsNextDay: true },
  ],
  shifts: [],
  pendingJobs: [],
  places: [{ id: 'p1', name: 'אילת אתר 123' }, { id: 'p2', name: 'דימונה 556' }, { id: 'p3', name: 'ערד 17' }, { id: 'p4', name: 'מצפה רמון' }],
  jobTypes: [{ id: 'j1', name: 'החלפת אנטנה' }, { id: 'j2', name: 'תחזוקת מצלמות' }],
  workKinds: [],
  postponeReasons: [],
  assistantNotes: [],
  departments: [],
  assistantExamples: [],
  vehicles: [],
}

// Confirmed requests that Claude handled, as the app keeps them on a yes.
const ex = (said: string, p: Parameters<typeof normalizeProposal>[0], asked = [said]): AssistantExample => ({
  id: said,
  said,
  did: '',
  createdAt: '2026-11-06T09:00:00.000Z', // Friday: "מחר" then = 11-07
  action: exampleAction(normalizeProposal(p), asked),
})
const JOB_EXAMPLES = [
  ex('תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה שני מטפסים', {
    jobs: [{ date: '2026-11-07', shiftKindId: 's2', location: 'אילת אתר 123', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 2 }] }],
  }),
  ex('תפתח עבודה מחר עבודת יום בדימונה 556 תחזוקת מצלמות טכנאי מצלמות אחד ותשבץ לי מישהו', {
    jobs: [{ date: '2026-11-07', shiftKindId: 's1', location: 'דימונה 556', jobDescription: 'תחזוקת מצלמות', staffing: [{ certificationIds: ['r4'], count: 1 }], autoAssign: true }],
  }),
]
const SICK_EXAMPLE = ex('אלי חולה היום', { editWorkers: [{ workerId: 'w3', status: 'sick', sickUntil: '2026-11-06' }] })

const data = (over: Partial<AppData> = {}): AppData => ({ ...base, assistantExamples: [...JOB_EXAMPLES, SICK_EXAMPLE], ...over })
const run = (said: string, d = data()) => handleFree(said, d, learn(d.assistantExamples, d), NOW)
const job = (r: Local) => (r?.kind === 'propose' ? r.proposal.jobs[0] : null)

describe('equipment questions', () => {
  const eq = (id: string, name: string, type: string, quantity: number, condition: string, lastCheck: string) => ({ id, name, type, model: '', lastCheck, quantity, condition, location: '' })
  const d = data({ equipment: [eq('a', 'ריתמת גוף', 'harness', 6, 'good', '2026-10-01'), eq('b', 'ריתמה עם חגורה', 'harness', 4, 'out', '2024-01-01'), eq('c', 'קסדה', 'helmet', 8, 'check', '2026-10-01')] })
  it('counts, and lists what is out, to check or late, free', () => {
    expect(run('כמה ריתמות יש', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('יש 10 ריתמות') })
    expect(run('כמה רקמות יש', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('יש 10') })
    expect(run('כמה רתמות יש', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('יש 10') })
    expect(run('מה מושבת', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('ריתמה עם חגורה') })
    expect(run('מה דורש בדיקה', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('קסדה') })
    expect(run('מה לא נבדק השנה', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('ריתמה עם חגורה') })
    expect(run('כמה סירות יש', d)).toMatchObject({ kind: 'say', text: expect.stringContaining('לא מצאתי') })
  })
})

describe('fixed commands', () => {
  it('opens screens and the assistant buttons', () => {
    expect(run('תפתח לי את היומן')).toMatchObject({ kind: 'open', screen: 'calendar' })
    expect(run('לך ליומן')).toMatchObject({ kind: 'open', screen: 'calendar' })
    expect(run('תראה לי את רשימת העובדים')).toMatchObject({ kind: 'open', screen: 'workers' })
    expect(run('תפתח לי את היומן האישי')).toMatchObject({ kind: 'open', screen: 'journal' })
    expect(run('תפתח את הרכבים')).toMatchObject({ kind: 'open', screen: 'vehicles' })
    expect(run('תפתח את הציוד')).toMatchObject({ kind: 'open', screen: 'equipment' })
    expect(run('תשתף את השבוע בווטסאפ')).toMatchObject({ kind: 'open', hint: 'shareWeek' })
    expect(run('תבקש אילוצים מהעובדים')).toMatchObject({ kind: 'open', hint: 'requestConstraints', screen: 'workers' })
    expect(run('שלח טופס אילוצים')).toMatchObject({ kind: 'open', hint: 'requestConstraints', screen: 'workers' })
    expect(run('תשלח את טופס האילוצים בווטסאפ')).toMatchObject({ kind: 'open', hint: 'requestConstraints', screen: 'workers' })
    expect(run('שלח אילוצים לקבוצה')).toMatchObject({ kind: 'open', hint: 'requestConstraints', screen: 'workers' })
    expect(run('תשלח את טופס האילוצים השבועי לעובדים')).toMatchObject({ kind: 'open', hint: 'requestConstraints', screen: 'workers' })
    for (const said of ['תשלח לעובדים את הסידור', 'תשלח את הסידור השבועי לקבוצה בווטסאפ', 'שתף את סידור העבודה'])
      expect(run(said)).toMatchObject({ kind: 'open', hint: 'shareWeek', screen: 'calendar' })
    for (const said of ['תשלח לעובדים את היומן', 'תשלח את הקישור ליומן לעובדים', 'שלח לקבוצה את הפורטל בווטסאפ', 'תפיץ את הקישור לפורטל'])
      expect(run(said)).toMatchObject({ kind: 'open', hint: 'workerCalendar', screen: 'workers' })
    expect(run('תפתח את היומן')).not.toHaveProperty('hint')
  })

  it('says who works on a day, from the data', () => {
    const d = data({ shifts: [shift('a', '2026-11-08', 'ערד 17', [['w1', 'r1'], ['w2', 'r1']], ['r1', 'r1'])] })
    expect(run('מי עובד מחר?', d)).toEqual({ kind: 'say', text: 'מחר יש עבודה אחת. יום בערד 17: דני לוי, יוסי כהן.' })
    expect(run('מי עובד ביום שלישי', d)).toEqual({ kind: 'say', text: 'ביום שלישי 10.11 אין עבודות.' })
  })
})

describe('jobs learned from Claude', () => {
  it('learns a role word from what Claude did', () => {
    const d = data({ assistantExamples: [ex('תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה שני רתכים', {
      jobs: [{ date: '2026-11-07', shiftKindId: 's2', location: 'אילת אתר 123', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 2 }] }],
    })] })
    expect(learn(d.assistantExamples, d).aliases['רתך']).toBe('r1')
  })

  it('"מטפסים" is the climber role, never a longer role that has the word in it', () => {
    const roles = [{ id: 'r1', name: 'טפסן' }, { id: 'r5', name: 'מנהל צוות מטפסים' }, { id: 'r2', name: 'חשמלאי' }]
    // Claude once took "מטפסים" as the manager and it was confirmed: that is not learned.
    const wrong = ex('תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה שני מטפסים', {
      jobs: [{ date: '2026-11-07', shiftKindId: 's2', location: 'אילת אתר 123', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r5'], count: 2 }] }],
    })
    const d = data({ certifications: roles, assistantExamples: [wrong, ...JOB_EXAMPLES] })
    expect(learn(d.assistantExamples, d).aliases['מטפס']).toBeUndefined()
    expect(job(run('תפתח עבודה ביום שלישי לילה בערד 17 החלפת אנטנה 2 מטפסים', d))).toMatchObject({ staffing: [{ certificationIds: ['r1'], count: 2 }] })
    // The manager is found only by his whole name.
    expect(job(run('תפתח עבודה ביום שלישי לילה בערד 17 החלפת אנטנה מנהל צוות מטפסים ושני מטפסים', d))).toMatchObject({ staffing: [{ certificationIds: ['r5'], count: 1 }, { certificationIds: ['r1'], count: 2 }] })
    // With a role called "מטפס" itself, singular and plural.
    const d2 = data({ certifications: [{ id: 'r5', name: 'מנהל צוות מטפסים' }, { id: 'r6', name: 'מטפס' }] })
    expect(job(run('תפתח עבודה ביום שלישי לילה בערד 17 החלפת אנטנה שלושה מטפסים', d2))).toMatchObject({ staffing: [{ certificationIds: ['r6'], count: 3 }] })
    expect(job(run('תפתח עבודה ביום שלישי לילה בערד 17 החלפת אנטנה מטפס אחד', d2))).toMatchObject({ staffing: [{ certificationIds: ['r6'], count: 1 }] })
  })

  it('opens a new job said the way a learned one was, with other details', () => {
    expect(job(run('תפתח עבודה ביום שלישי לילה בערד 17 החלפת אנטנה שלושה מטפסים'))).toMatchObject({
      date: '2026-11-10', shiftKindId: 's2', location: 'ערד 17', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 3 }], autoAssign: false,
    })
    expect(job(run('תפתח עבודה בשני יום בדימונה 556 החלפת כבלים שני חשמלאים וטפסן ותשבץ'))).toMatchObject({
      date: '2026-11-09', shiftKindId: 's1', location: 'דימונה 556', jobDescription: 'החלפת כבלים', staffing: [{ certificationIds: ['r2'], count: 2 }, { certificationIds: ['r1'], count: 1 }], autoAssign: true,
    })
  })

  it('the proposal it makes is valid and says what will be done', () => {
    const r = run('תפתח עבודה מחר לילה במצפה רמון החלפת אנטנה שני מטפסים')
    expect(r?.kind).toBe('propose')
    if (r?.kind !== 'propose') return
    expect(proposalErrors(r.proposal, data())).toEqual([])
    expect(r.proposal.summary).toBe('עבודה חדשה: לילה מחר, במצפה רמון, החלפת אנטנה. צריך 2 טפסן. לאשר, או שיש עוד תיקון?')
  })

  it('asks for a missing detail, then finishes with the answer', () => {
    const d = data()
    const L = learn(d.assistantExamples, d)
    // Assigning people needs a date.
    const first = handleFree('תפתח עבודה לילה בערד 17 החלפת אנטנה שני מטפסים ותשבץ', d, L, NOW)
    expect(first).toMatchObject({ kind: 'ask', question: 'באיזה יום?' })
    if (first?.kind !== 'ask') return
    const next = continueJob('ביום ראשון', first.pending, d, L, NOW)
    expect(job(next)).toMatchObject({ date: '2026-11-08', location: 'ערד 17' })
    // An answer that is not an answer goes to Claude.
    expect(continueJob('דני חולה', first.pending, d, L, NOW)).toBeNull()
  })

  it('sends to Claude whatever it did not learn', () => {
    for (const s of [
      'דני חולה, הוא לא יכול לצאת ביום ראשון לאילת. מה עושים?',
      'תזכור שאבי לא עושה לילות בכלל',
      'מי בדרך כלל עובד באילת?',
      // Moving a job is free since 2026-11-30 ("templates: move a job").
      // Closing a night job is free since 2026-11-30 ("templates: absences, closing, a worker into a job").
      'תמחק את העבודה של מחר בערד 17',
      // A worker named for a new job is free since 2026-11-30 ("templates: workers named for a new job").
      'כמה מטפסים יש לי מחר',
      'מי עובד מחר באילת',
    ])
      expect([s, run(s)]).toEqual([s, null])
  })

  it('a role word it never saw goes to Claude before Claude taught it', () => {
    // "רתכים" is not a role in the lists; before Claude taught it, it is not understood.
    expect(run('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני רתכים', data({ assistantExamples: [] }))).toBeNull()
    expect(job(run('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני טפסנים', data({ assistantExamples: [] })))).toMatchObject({ staffing: [{ certificationIds: ['r1'], count: 2 }] })
  })
})

describe('a new job, any phrasing, from the first time', () => {
  const none = (said: string) => run(said, data({ assistantExamples: [] }))

  it('understands other verbs, with nothing learned', () => {
    for (const s of [
      'תייצר לי עבודה מחר לילה בערד 17 החלפת אנטנה',
      'תכניס לי עבודה מחר לילה בערד 17 החלפת אנטנה',
      'תוסיף עבודה מחר לילה בערד 17 החלפת אנטנה',
      'תרשום עבודה מחר לילה בערד 17 החלפת אנטנה',
      'עבודה חדשה מחר לילה בערד 17 החלפת אנטנה',
      'יש לי עבודה חדשה מחר לילה בערד 17 החלפת אנטנה',
      'תקבע עבודה לילה מחר החלפת אנטנה בערד 17',
      'בבקשה תפתחי עבודה חדשה מחר לילה בערד 17 החלפת אנטנה',
    ])
      expect([s, job(none(s))]).toEqual([s, expect.objectContaining({ date: '2026-11-08', shiftKindId: 's2', location: 'ערד 17', jobDescription: 'החלפת אנטנה', autoAssign: false })])
  })

  it('with no date the job goes to the לשיבוץ list, and the proposal is valid', () => {
    const d = data({ assistantExamples: [] })
    const r = none('תכניס לי עבודה לילה בערד 17 החלפת אנטנה שני טפסנים')
    expect(job(r)).toMatchObject({ date: '', location: 'ערד 17', staffing: [{ certificationIds: ['r1'], count: 2 }] })
    if (r?.kind !== 'propose') return
    expect(proposalErrors(r.proposal, d)).toEqual([])
    expect(r.proposal.summary).toBe('עבודה חדשה: לילה, בלי תאריך, לרשימת לשיבוץ, בערד 17, החלפת אנטנה. צריך 2 טפסן. לאשר, או שיש עוד תיקון?')
  })

  it('partial details are fine: a place, or a description, is enough', () => {
    expect(job(none('תוסיף עבודה יום בדימונה 556'))).toMatchObject({ date: '', location: 'דימונה 556', jobDescription: '', staffing: [] })
    expect(job(none('תפתח עבודה יום מחר תחזוקת מצלמות'))).toMatchObject({ date: '2026-11-08', location: '', jobDescription: 'תחזוקת מצלמות' })
    expect(job(none('תרשום עבודת לילה החלפת כבלים'))).toMatchObject({ location: '', jobDescription: 'החלפת כבלים' })
    const r = none('תוסיף עבודה יום בדימונה 556')
    if (r?.kind === 'propose') expect(r.proposal.summary).toBe('עבודה חדשה: יום, בלי תאריך, לרשימת לשיבוץ, בדימונה 556. לאשר, או שיש עוד תיקון?')
  })

  it('asks the kind when not said, and where when neither a place nor a description was said', () => {
    const d = data({ assistantExamples: [] })
    const L = learn([], d)
    const a = handleFree('תפתח עבודה מחר בערד 17', d, L, NOW)
    expect(a).toMatchObject({ kind: 'ask', question: 'איזו עבודה, יום, לילה?' })
    if (a?.kind !== 'ask') return
    expect(job(continueJob('לילה', a.pending, d, L, NOW))).toMatchObject({ date: '2026-11-08', shiftKindId: 's2', location: 'ערד 17' })
    const b = handleFree('תייצר לי עבודה חדשה לילה', d, L, NOW)
    expect(b).toMatchObject({ kind: 'ask', question: 'איפה?' })
    if (b?.kind !== 'ask') return
    expect(job(continueJob('במצפה רמון', b.pending, d, L, NOW))).toMatchObject({ date: '', location: 'מצפה רמון' })
    // With one kind of job only, that is the kind.
    const one = data({ assistantExamples: [], shiftDefinitions: [base.shiftDefinitions[0]] })
    expect(job(run('תפתח עבודה מחר בערד 17', one))).toMatchObject({ shiftKindId: 's1' })
  })

  it('"לא יודע" to the kind of a job with no date: saved to לשיבוץ without a kind (the owner, 2026-11-08)', () => {
    const d = data({ assistantExamples: [] })
    const L = learn([], d)
    const a = handleFree('תפתח עבודה בערד 17 החלפת אנטנה', d, L, NOW)
    expect(a).toMatchObject({ kind: 'ask', question: 'איזו עבודה, יום, לילה?' })
    if (a?.kind !== 'ask') return
    for (const said of ['לא יודע', 'אני עוד לא יודע אם יום או לילה, תשאיר פתוח', 'תשאיר את זה פתוח']) {
      const r = continueJob(said, a.pending, d, L, NOW)
      expect(job(r)).toMatchObject({ date: '', shiftKindId: '', location: 'ערד 17' })
      if (r?.kind !== 'propose') continue
      expect(proposalErrors(r.proposal, d)).toEqual([])
      expect(r.proposal.summary).toContain('בלי סוג משמרת, בלי תאריך, לרשימת לשיבוץ')
    }
    // Something else than "don't know" is not taken as one.
    expect(continueJob('דני חולה', a.pending, d, L, NOW)).toBeNull()
    // A job with a date still needs its kind.
    const dated = handleFree('תפתח עבודה מחר בערד 17', d, L, NOW)
    if (dated?.kind !== 'ask') throw new Error('expected a question')
    expect(continueJob('לא יודע', dated.pending, d, L, NOW)).toBeNull()
  })

  it('a place not in the lists, said with ב, is the place (the owner sentence, 2026-11-08)', () => {
    expect(job(none('תכניס לי עבודה בערד עבודה לילה החלפת אנטנה'))).toMatchObject({ date: '', shiftKindId: 's2', location: 'ערד 17', jobDescription: 'החלפת אנטנה' })
    expect(job(none('תכניס עבודה מחר לילה החלפת אנטנה בבאר שבע'))).toMatchObject({ location: 'באר שבע', jobDescription: 'החלפת אנטנה' })
    expect(job(none('תפתח עבודה לילה בירוחם החלפת כבלים'))).toMatchObject({ location: 'ירוחם', jobDescription: 'החלפת כבלים' })
    expect(job(none('תפתח עבודה לילה בירוחם'))).toMatchObject({ location: 'ירוחם', jobDescription: '' })
    expect(job(none('תפתח עבודה לילה בבאר שבע החלפת כבלים'))).toMatchObject({ location: 'באר שבע', jobDescription: 'החלפת כבלים' })
    expect(job(none('תפתח עבודה לילה בדיקת מצלמות'))).toMatchObject({ location: '', jobDescription: 'בדיקת מצלמות' })
    // A place of a name and a number, or a number alone.
    expect(job(none('תפתח עבודה לילה בירוחם 12 החלפת כבלים'))).toMatchObject({ location: 'ירוחם 12', jobDescription: 'החלפת כבלים' })
    expect(job(none('תפתח עבודה לילה ב-556 החלפת כבלים'))).toMatchObject({ location: '556', jobDescription: 'החלפת כבלים' })
    expect(job(none('תפתח עבודה לילה ב556'))).toMatchObject({ location: '556' })
    expect(job(none('תפתח עבודה לילה בבאר שבע 9 החלפת אנטנה'))).toMatchObject({ location: 'באר שבע 9', jobDescription: 'החלפת אנטנה' })
    expect(none('תפתח עבודה לילה החלפת כבלים 12')).toBeNull() // a number tied to no place
    // The owner's examples (2026-11-08).
    expect(job(none('תפתח עבודה לילה בנהריה החלפת אנטנה'))).toMatchObject({ location: 'נהריה', jobDescription: 'החלפת אנטנה' })
    expect(job(none('תפתח עבודה לילה ב 1301 החלפת אנטנה'))).toMatchObject({ location: '1301', jobDescription: 'החלפת אנטנה' })
    expect(job(none('תפתח עבודה לילה בנהלל 33 החלפת אנטנה'))).toMatchObject({ location: 'נהלל 33', jobDescription: 'החלפת אנטנה' })
    expect(job(none('תפתח עבודה לילה בקניון הדרים החלפת אנטנה'))).toMatchObject({ location: 'קניון הדרים', jobDescription: 'החלפת אנטנה' })
    expect(job(none('תפתח עבודה לילה בקניון הדרים'))).toMatchObject({ location: 'קניון הדרים', jobDescription: '' })
  })

  it('a place a job was already at is known from then on', () => {
    const d = data({ assistantExamples: [], pendingJobs: [{ id: 'x', location: 'תחנת הכוח רוטנברג', jobDescription: '', staffing: [], shiftDefinitionId: 's1', reasonIds: [], createdAt: '' }] })
    expect(job(run('תפתח עבודה לילה בתחנת הכוח רוטנברג החלפת כבלים', d))).toMatchObject({ location: 'תחנת הכוח רוטנברג', jobDescription: 'החלפת כבלים' })
    expect(none('תפתח עבודה לילה בירוחם בדימונה החלפת כבלים')).toBeNull() // two places
  })

  it('anything else about jobs still goes to Claude', () => {
    for (const s of [
      'תפתח את העבודה של מחר', // a job that exists
      'תוסיף לעבודה בערד 17 עוד טפסן',
      'תפתח שתי עבודות מחר בערד 17',
      'תוסיף עבודה מחר לילה בערד 17 מה צריך',
      'תכניס עבודה מחר בערד 17 החלפת אנטנה ותעביר את דני',
      'תוסיף עבודה מחר בערד 17 לילה 3',
      'מה העבודה מחר בערד 17',
      'עבודה מחר בערד 17', // no verb: maybe a question
    ])
      expect([s, none(s)]).toEqual([s, null])
  })
})

describe('a sick worker, learned from Claude', () => {
  it('marks him sick when he has no job', () => {
    const r = run('יוסי חולה היום')
    expect(r?.kind).toBe('propose')
    if (r?.kind !== 'propose') return
    expect(r.proposal.editWorkers).toEqual([expect.objectContaining({ workerId: 'w2', status: 'sick', sickUntil: '2026-11-07' })])
    expect(r.proposal.summary).toBe('יוסי כהן חולה עד היום. הוא לא משובץ לעבודה בימים האלה. לאשר, או שיש עוד תיקון?')
  })

  it('when he is in a job, offers a free replacement at once', () => {
    const d = data({ shifts: [shift('a', '2026-11-08', 'ערד 17', [['w2', 'r1']], ['r1'])] })
    const r = run('יוסי חולה עד מחר', d)
    expect(r?.kind).toBe('advise')
    if (r?.kind !== 'advise') return
    expect(r.spoken).toMatch(/^יוסי משובץ מחר בעבודה בערד 17\. .+ לעשות את זה, או פתרון אחר\?$/)
    expect(r.options.length).toBeGreaterThan(0)
    expect(r.extra.editWorkers[0]).toMatchObject({ workerId: 'w2', status: 'sick', sickUntil: '2026-11-08' })
  })

  it('anything more than "<name> is sick <when>" goes to Claude', () => {
    expect(run('יוסי חולה ודני בחופש')).toBeNull()
    expect(run('יוסי ודני חולים היום')).toBeNull()
  })
})

describe('what a confirmed proposal teaches', () => {
  it('only one new job, or one worker sick', () => {
    expect(exampleAction(normalizeProposal({ jobs: [{ date: '2026-11-08' }], workers: [{ firstName: 'x' }] }), ['a'])).toBeUndefined()
    expect(exampleAction(normalizeProposal({ jobs: [{}, {}] }), ['a'])).toBeUndefined()
    expect(exampleAction(normalizeProposal({ editWorkers: [{ workerId: 'w1', status: 'sick', sickUntil: '2026-11-08' }], setCrews: [{ shiftId: 'a', crew: [] }] }), ['דני חולה', 'פתרון 1'])).toEqual({
      type: 'sick', said: 'דני חולה', workerId: 'w1', until: '2026-11-08',
    })
  })
})

describe('names as speech recognition writes them', () => {
  it('learns from "<first> <last> חולה" and handles another worker said with a slightly different last name', () => {
    const d = data({
      assistantExamples: [ex('אבי אלפסי חולה מחר', { editWorkers: [{ workerId: 'w6', status: 'sick', sickUntil: '2026-11-07' }], lessons: ['x'], rememberNotes: ['y'] })],
    })
    const r = run('משה תורגמן חולה היום', d)
    expect(r?.kind).toBe('propose')
    if (r?.kind === 'propose') expect(r.proposal.editWorkers[0]).toMatchObject({ workerId: 'w5', status: 'sick', sickUntil: '2026-11-07' })
  })

  it('a last name too different is not taken as his', () => {
    expect(run('משה גולדברג חולה היום')).toBeNull()
  })
})

describe('sick tomorrow', () => {
  it('is an absence tomorrow, not sick from today', () => {
    const r = run('יוסי חולה מחר')
    expect(r?.kind).toBe('propose')
    if (r?.kind !== 'propose') return
    expect(r.proposal.editWorkers).toEqual([])
    expect(r.proposal.addConstraints).toEqual([{ workerId: 'w2', from: '2026-11-08', to: '2026-11-08', nightsOnly: false, note: 'מחלה', kind: '' }])
    expect(r.proposal.summary).toBe('יוסי כהן חולה מחר. הוא לא משובץ לעבודה בימים האלה. לאשר, או שיש עוד תיקון?')
  })

  it('"עד מחר" is sick from today', () => {
    const r = run('יוסי חולה עד מחר')
    if (r?.kind === 'propose') expect(r.proposal.editWorkers[0]).toMatchObject({ status: 'sick', sickUntil: '2026-11-08' })
    else throw new Error(JSON.stringify(r))
  })

  it('a sickness ahead that Claude saved as an absence is learned too', () => {
    const d = data({ assistantExamples: [ex('אבי אלפסי חולה מחר', { addConstraints: [{ workerId: 'w6', from: '2026-11-07', to: '2026-11-07', note: 'מחלה' }] })] })
    expect(run('דני חולה מחרתיים', d)?.kind).toBe('propose')
  })
})

describe('sick from the first time, and picking by voice', () => {
  it('"<worker> חולה" works with nothing learned yet', () => {
    const d = data({ assistantExamples: [] })
    expect(run('אלי פרץ חולה מחר', d)?.kind).toBe('propose')
  })

  it('the sickness of the first sentence goes with a replacement Claude ranked', () => {
    const d = data({ assistantExamples: [] })
    const plan = sickPlan('אלי פרץ חולה מחר', d, learn([], d), NOW)
    expect(plan?.extra.addConstraints).toEqual([{ workerId: 'w3', from: '2026-11-08', to: '2026-11-08', nightsOnly: false, note: 'מחלה', kind: '' }])
    expect(sickPlan('אלי פרץ חולה מחר ותבדוק מי פנוי', d, learn([], d), NOW)).toBeNull()
  })

  it('understands a spoken pick', () => {
    expect(pickedOption('כן', 3)).toBe(0)
    expect(pickedOption('תעשה את זה', 3)).toBe(0)
    expect(pickedOption('הראשון', 3)).toBe(0)
    expect(pickedOption('פתרון 2', 3)).toBe(1)
    expect(pickedOption('את השני', 3)).toBe(1)
    expect(pickedOption('השלישי', 2)).toBeNull()
    expect(pickedOption('לא, תחפש מישהו אחר', 3)).toBeNull()
  })
})

describe('worker names said a little differently (typos, speech recognition, English)', () => {
  const sickOf = (r: Local) => (r?.kind === 'propose' ? r.proposal.editWorkers[0]?.workerId ?? r.proposal.addConstraints[0]?.workerId : null)

  it('finds the closest worker', () => {
    expect(sickOf(run('יוסיי חולה היום'))).toBe('w2') // a letter too many
    expect(sickOf(run('דאני חולה היום'))).toBe('w1') // a vowel letter added
    expect(sickOf(run('משה טורגמן חולה היום'))).toBe('w5') // ט for ת in the last name
    expect(sickOf(run('Yossi חולה היום'))).toBe('w2') // written in English
    expect(sickOf(run('moshe חולה היום'))).toBe('w5')
    expect(sickOf(run('ליוסי חולה היום'))).toBe('w2')
  })

  it('a card written in English is found by its Hebrew sound', () => {
    const d = data({ workers: [...base.workers, w('w7', 'David', 'Smith', ['r1'])] })
    expect(sickOf(run('דוד חולה היום', d))).toBe('w7')
    expect(sickOf(run('דייויד סמית חולה היום', d))).toBe('w7')
  })

  it('says there is no such worker when no name is even near, and never guesses', () => {
    for (const [s, name] of [['גלעד חולה היום', 'גלעד'], ['שמעון חולה מחר', 'שמעון'], ['גלעד ברק חולה היום', 'גלעד ברק']])
      expect(run(s)).toEqual({ kind: 'say', text: `לא מצאתי עובד בשם ${name}, ואין ברשימה שם דומה. אפשר לומר שוב, עם השם כמו שהוא ברשימת העובדים.` })
  })

  it('a name that is no worker: offers the nearest ones to pick, and "כן" takes the only one offered (owner, 2026-11-23)', () => {
    const r = run('רונן חולה היום')
    expect(r).toMatchObject({ kind: 'which', question: 'לא מצאתי עובד בשם רונן. אולי התכוונת לרון מזרחי?' })
    if (r?.kind !== 'which') throw new Error()
    const L = learn(base.assistantExamples, base)
    expect(sickOf(continueWho('כן', r.pending, base, L, NOW)?.local ?? null)).toBe('w4')
    expect(continueWho('כן', r.pending, base, L, NOW)?.text).toBe('רון מזרחי חולה היום')
    expect(continueWho('לא', r.pending, base, L, NOW)).toBeNull()
    // Close to several: all of them, closest first, picked by name or by order.
    const m = run('אמי חולה מחר')
    expect(m).toMatchObject({ kind: 'which', question: 'לא מצאתי עובד בשם אמי. אולי התכוונת לאלי פרץ או אבי אלפסי?' })
    if (m?.kind !== 'which') throw new Error()
    expect(sickOf(continueWho('אבי', m.pending, base, L, NOW)?.local ?? null)).toBe('w6')
    expect(sickOf(continueWho('הראשון', m.pending, base, L, NOW)?.local ?? null)).toBe('w3')
    expect(continueWho('כן', m.pending, base, L, NOW)).toBeNull() // two offered: "כן" says nothing
  })

  it('asks which one when two workers are about equally close', () => {
    const d = data({ workers: [...base.workers, w('w8', 'יוסי', 'לוי', ['r1'])] })
    const r = run('יוסי חולה היום', d)
    expect(r).toMatchObject({ kind: 'which', question: 'למי התכוונת, יוסי כהן או יוסי לוי?' })
    if (r?.kind !== 'which') return
    const L = learn(d.assistantExamples, d)
    expect(sickOf(continueWho('לוי', r.pending, d, L, NOW)?.local ?? null)).toBe('w8')
    expect(sickOf(continueWho('יוסי כהן', r.pending, d, L, NOW)?.local ?? null)).toBe('w2')
    expect(sickOf(continueWho('השני', r.pending, d, L, NOW)?.local ?? null)).toBe('w8')
    expect(continueWho('יוסי כהן', r.pending, d, L, NOW)?.text).toBe('יוסי כהן חולה היום')
    expect(continueWho('דני', r.pending, d, L, NOW)).toBeNull() // not one of them: Claude
    expect(continueWho('כן', r.pending, d, L, NOW)).toBeNull()
    // The last name said decides at once.
    expect(sickOf(run('יוסי לוי חולה היום', d))).toBe('w8')
  })

  it('asks also when a misheard name is equally near two', () => {
    const d = data({ workers: [...base.workers, w('w9', 'אלון', 'שחר', ['r1']), w('w10', 'אילן', 'גבאי', ['r1'])] })
    expect(run('אלן חולה היום', d)).toMatchObject({ kind: 'which', question: 'למי התכוונת, אלון שחר או אילן גבאי?', pending: { ids: ['w9', 'w10'] } })
    expect(sickOf(run('אילן חולה היום', d))).toBe('w10') // the exact name wins
    expect(sickOf(run('אלן גבאי חולה היום', d))).toBe('w10') // the last name decides
  })

  it('ordinary words are not names', () => {
    expect(run('הילד שלי חולה היום')).toBeNull()
    expect(run('מישהו חולה היום')).toBeNull()
    expect(run('אני חולה היום')).toBeNull()
  })
})

describe('learned patterns keep values as slots', () => {
  it('a date in digits and a new place in the example are not part of the template', () => {
    const d = data({
      assistantExamples: [
        ex('תפתח עבודה ב-15.11 לילה בבאר שבע 9 החלפת אנטנה שני מטפסים', {
          jobs: [{ date: '2026-11-15', shiftKindId: 's2', location: 'באר שבע 9', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 2 }] }],
        }),
      ],
    })
    expect(learn(d.assistantExamples, d).job.words).toEqual([['תפתח', 'עבודה']])
    const r = job(run('תפתח עבודה ב-20.11 יום בערד 17 תחזוקת מצלמות 3 מטפסים', d))
    expect(r).toMatchObject({ date: '2026-11-20', shiftKindId: 's1', location: 'ערד 17', jobDescription: 'תחזוקת מצלמות', staffing: [{ certificationIds: ['r1'], count: 3 }] })
  })

  it('a misspelled name in the example is a slot too', () => {
    const d = data({ assistantExamples: [ex('יוסיי חולה עד מחר', { editWorkers: [{ workerId: 'w2', status: 'sick', sickUntil: '2026-11-07' }] })] })
    expect(learn(d.assistantExamples, d).sick.words[0]).toEqual(['חולה'])
  })

  it('reads dates in digits and "בעוד"', () => {
    const until = (r: Local) => (r?.kind === 'propose' ? r.proposal.editWorkers[0]?.sickUntil ?? r.proposal.addConstraints[0]?.from : null)
    expect(until(run('יוסי חולה עד 10.11'))).toBe('2026-11-10')
    expect(until(run('יוסי חולה בעוד יומיים'))).toBe('2026-11-09')
    expect(run('יוסי חולה בעוד יומיים')).toMatchObject({ kind: 'propose', proposal: { editWorkers: [], addConstraints: [{ workerId: 'w2', from: '2026-11-09' }] } })
    expect(until(run('יוסי חולה עד 3.1'))).toBe('2027-01-03') // the next 3.1
    expect(run('יוסי חולה עד 31.2')).toBeNull() // not a real date: Claude
  })
})

describe('a new worker, from the first time', () => {
  const none = (said: string) => run(said, data({ assistantExamples: [] }))
  const added = (r: Local) => (r?.kind === 'propose' ? r.proposal.workers[0] : null)

  it('adds a worker said in many ways, with a phone and a role', () => {
    for (const [s, want] of [
      ['תוסיף עובד חדש משה גולן 050-1234567', { firstName: 'משה', lastName: 'גולן', mobilePhone: '0501234567' }],
      ['תוסיף לי עובד בשם שמעון ביטון טלפון 0521234567', { firstName: 'שמעון', lastName: 'ביטון', mobilePhone: '0521234567' }],
      ['תכניס עובד חדש אורי דהן 054 123 4567 הוא חשמלאי', { firstName: 'אורי', lastName: 'דהן', mobilePhone: '0541234567', certificationIds: ['r2'] }],
      ['תרשום עובדת חדשה מירב שושן הטלפון שלה 0531112222', { firstName: 'מירב', lastName: 'שושן', mobilePhone: '0531112222' }],
      ['תוסיף עובד טפסן קובי אזולאי 0507654321', { firstName: 'קובי', lastName: 'אזולאי', certificationIds: ['r1'] }],
      ['תוסיף עובד חדש רפאל', { firstName: 'רפאל', lastName: '', mobilePhone: '' }],
      ['הוסף עובד חדש בן חיים אלמוג נייד +972501234567', { firstName: 'בן', lastName: 'חיים אלמוג', mobilePhone: '+972501234567' }],
    ] as const)
      expect([s, added(none(s))]).toEqual([s, expect.objectContaining(want)])
  })

  it('the proposal is valid and says what will be saved', () => {
    const r = none('תכניס עובד חדש אורי דהן 054-1234567 חשמלאי')
    if (r?.kind !== 'propose') throw new Error(JSON.stringify(r))
    expect(proposalErrors(r.proposal, data())).toEqual([])
    expect(r.proposal.summary).toBe('עובד חדש: אורי דהן, טלפון 0541234567, הסמכה חשמלאי. לאשר, או שיש עוד תיקון?')
  })

  it('a name already in the list is said back, free', () => {
    expect(none('תוסיף עובד חדש יוסי כהן 0501234567')).toMatchObject({ kind: 'say', text: expect.stringContaining('כבר יש ברשימה עובד בשם יוסי כהן') })
  })

  it('anything more goes to Claude', () => {
    for (const s of [
      'תוסיף שני עובדים משה גולן 0501234567 ושמעון ביטון 0521234567',
      'תוסיף לעובד יוסי טלפון 0501234567', // an existing worker
      'תוסיף עובד חדש משה גולן מחר לילה', // a date and a kind
      'תוסיף עובד חדש מה השם שלו',
      'תוסיף עובד חדש 0501234567', // no name
      'תוסיף עובד חדש משה גולן 0501234567 ותשבץ אותו מחר',
      'מי העובד החדש',
    ])
      expect([s, none(s)?.kind === 'propose' ? 'propose' : none(s)]).toEqual([s, null])
  })
})

describe('why a sentence went to Claude (the log)', () => {
  const why = (said: string, d = data()) => whyNotFree(said, d, learn(d.assistantExamples, d), NOW)

  it('names an action not learned yet, and what was understood', () => {
    const r = why('תעביר את דני לעבודה בערד 17 ביום ראשון')
    expect(r.reason).toContain('a job that exists')
    expect(r.understood).toContain('workers: דני')
    expect(r.understood).toContain('place: ערד 17')
    expect(r.understood).toContain('date: 2026-11-08')
    expect(r.understood).toContain('"תעביר"')
  })

  it('names the words that stopped a learned sickness', () => {
    expect(why('יוסי חולה מאוד היום').reason).toBe('sick: words not learned for sickness: "מאוד"')
    expect(why('יוסי ודני חולים היום').reason).toMatch(/^(?:sick|no learned)/)
    expect(why('יוסי חולה היום בערד 17').reason).toContain('also has a place')
  })

  it('says a job that names a worker is not learned yet', () => {
    expect(why('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני מטפסים עם דני').reason).toContain('names a worker')
  })

  it('never claims a reason for what the free path does do', () => {
    // A sanity check: these are done free, so they never reach the log.
    expect(run('יוסי חולה היום')).not.toBeNull()
    expect(run('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני מטפסים')).not.toBeNull()
  })
})

describe('one long sentence with several requests', () => {
  const split = (said: string, d = data()) => splitFree(said, d, learn(d.assistantExamples, d), NOW)
  const kinds = (s: ReturnType<typeof split>) => s && { known: s.known.map((k) => [k.text, k.local.kind]), unknown: s.unknown }

  it('does every known part free and sends nothing when all are known', () => {
    const s = split('יוסי חולה היום ותפתח עבודה ביום שלישי לילה בערד 17')
    expect(kinds(s)).toEqual({ known: [['יוסי חולה היום', 'propose'], ['תפתח עבודה ביום שלישי לילה בערד 17', 'propose']], unknown: [] })
    const { proposal } = knownResult(s!)
    expect(proposal!.jobs).toHaveLength(1)
    expect(proposal!.editWorkers[0]).toMatchObject({ workerId: 'w2', status: 'sick' })
    expect(proposal!.summary.match(/לאשר/g)).toHaveLength(1)
    expect(proposalErrors(proposal!, data())).toEqual([])
  })

  it('two sick workers said with "ו" are two requests when each one is known', () => {
    expect(kinds(split('יוסי חולה היום ודני חולה היום'))).toEqual({ known: [['יוסי חולה היום', 'propose'], ['דני חולה היום', 'propose']], unknown: [] })
  })

  it('sends only the unknown part to Claude, with the whole sentence as context', () => {
    const said = 'תפתח עבודה ביום שלישי לילה בערד 17, ותבדוק למה רון לא שובץ בשבוע שעבר'
    const s = split(said)
    expect(kinds(s)).toEqual({ known: [['תפתח עבודה ביום שלישי לילה בערד 17', 'propose']], unknown: ['תבדוק למה רון לא שובץ בשבוע שעבר'] })
    const turn = claudePart(s!, said)
    expect(turn.startsWith('תבדוק למה רון לא שובץ בשבוע שעבר')).toBe(true)
    expect(turn).toContain('אל תעשה אותם')
    expect(turn).toContain(said)
  })

  it('a question about the day is said, and joins with a job', () => {
    const d = data({ shifts: [shift('a', '2026-11-08', 'ערד 17', [['w1', 'r1']], ['r1'])] })
    const s = split('מי עובד מחר וגם תפתח עבודה ביום שלישי בערד 17 לילה', d)
    expect(kinds(s)).toEqual({ known: [['מי עובד מחר', 'say'], ['תפתח עבודה ביום שלישי בערד 17 לילה', 'propose']], unknown: [] })
    expect(knownResult(s!).says).toEqual(['מחר יש עבודה אחת. יום בערד 17: דני לוי.'])
  })

  it('"ותשבץ" stays part of the job, and a job with "ו" in its words is not cut', () => {
    expect(split('תפתח עבודה מחר לילה בערד 17 ותשבץ לי מישהו')).toBeNull()
    expect(split('יוסי ודני חולים היום')).toBeNull()
  })

  it('a correction or a lone detail sends the whole sentence to Claude', () => {
    expect(split('תפתח עבודה מחר לילה בערד 17, לא, ביום שלישי')).toBeNull()
    expect(split('תפתח עבודה מחר לילה בערד 17, ביום שלישי')).toBeNull()
    expect(split('יוסי חולה היום, בערד 17')).toBeNull()
  })

  it('one request, or nothing known, is not split', () => {
    expect(split('תפתח עבודה מחר לילה בערד 17')).toBeNull()
    expect(split('תעביר את רון לעבודה בערד, ותבדוק מי פנוי ביום שלישי')).toBeNull()
  })

  it('a part the app would ask about is left to Claude', () => {
    // No kind said: the app would ask "איזו עבודה". In a long sentence that part goes to Claude.
    expect(kinds(split('יוסי חולה היום ותפתח עבודה בערד 17'))).toEqual({ known: [['יוסי חולה היום', 'propose']], unknown: ['תפתח עבודה בערד 17'] })
  })
})

describe('certifications in the plural (the user, 2026-11-08)', () => {
  const certs = [{ id: 'c1', name: 'רתך' }, { id: 'c2', name: 'טיפוס' }, { id: 'c3', name: 'חשמלאי מוסמך' }, { id: 'c4', name: 'עבודה בגובה' }]
  const d = () => data({ certifications: [...base.certifications, ...certs] })
  const staff = (said: string) => job(run(said, d()))?.staffing.map((s) => [s.count, ...(s.certificationIds ?? [])])

  it('a certification, singular or plural, is a place with the general role and that certification', () => {
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה רתך')).toEqual([[1, 'c1']])
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני רתכים')).toEqual([[2, 'c1']])
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה 3 חשמלאים מוסמכים')).toEqual([[3, 'c3']])
  })
  it('a certification of several words, singular or plural, with a count', () => {
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני טכנאי מצלמות')).toEqual([[2, 'r4']])
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה טכנאי מצלמות אחד')).toEqual([[1, 'r4']])
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה 2 חשמלאים')).toEqual([[2, 'r2']])
  })
  it('two certifications in one sentence', () => {
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני מטפסים ורתך')).toEqual([[2, 'r1'], [1, 'c1']])
  })
  it('a word heard a little wrong ("רתח") is the certification', () => {
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני מטפסים ותוסיף גם רתח')).toEqual([[2, 'r1'], [1, 'c1']])
  })
  it('a new worker with a certification', () => {
    const r = run('תוסיף עובד חדש חגי מלכה טלפון 0535765663 הסמכה רתך', d())
    expect(r).toMatchObject({ kind: 'propose' })
    if (r?.kind === 'propose') {
      expect(r.proposal.workers[0]).toMatchObject({ firstName: 'חגי', lastName: 'מלכה', certificationIds: ['c1'] })
      expect(r.proposal.summary).toContain('הסמכה רתך')
    }
  })
  it('"מטפסים" asks for the certification "טיפוס"; "2 כללי" are places anyone fills', () => {
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני מטפסים')).toEqual([[2, 'r1']]) // the list's own "טפסן"
    const onlyClimb = () => data({ certifications: [{ id: 'c2', name: 'טיפוס' }, { id: 'c1', name: 'רתך' }] })
    const staffIn = (said: string) => job(run(said, onlyClimb()))?.staffing.map((s) => [s.count, ...(s.certificationIds ?? [])])
    expect(staffIn('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה שני מטפסים ורתך')).toEqual([[2, 'c2'], [1, 'c1']])
    expect(staffIn('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה 2 כללי ורתך')).toEqual([[2], [1, 'c1']])
  })
  it('does not turn ordinary words or worker names into a certification', () => {
    expect(staff('תפתח עבודה מחר לילה בערד 17 החלפת אנטנה')).toEqual([])
    expect(run('יוסי חולה מחר', d())).toMatchObject({ kind: 'propose' })
  })
})

describe('the log, 2026-11-23: "כחולה" and "מי חולה"', () => {
  it('"X כחולה מחר" (speech recognition) is "X חולה מחר"', () => {
    const r = run('יוסי כחולה מחר')
    expect(r?.kind).toBe('propose')
    if (r?.kind !== 'propose') return
    expect(r.proposal.addConstraints).toEqual([{ workerId: 'w2', from: '2026-11-08', to: '2026-11-08', nightsOnly: false, note: 'מחלה', kind: '' }])
    expect(r.proposal.summary).toBe('יוסי כהן חולה מחר. הוא לא משובץ לעבודה בימים האלה. לאשר, או שיש עוד תיקון?')
    const today = run('דני כחולה היום')
    if (today?.kind === 'propose') expect(today.proposal.editWorkers[0]).toMatchObject({ workerId: 'w1', status: 'sick', sickUntil: '2026-11-07' })
    else throw new Error(JSON.stringify(today))
  })

  it('a geresh name said with "כחולה" is still the worker', () => {
    const r = run('משה תורג׳מן כחולה מחר')
    expect(r?.kind).toBe('propose')
    if (r?.kind === 'propose') expect(r.proposal.addConstraints[0]).toMatchObject({ workerId: 'w5' })
  })

  it('"כחולה" with more in the sentence still goes to Claude', () => {
    expect(run('יוסי ודני כחולה מחר')?.kind).not.toBe('propose')
    expect(run('יוסי כחולה מחר בערד 17')?.kind).not.toBe('propose')
    expect(run('הרכב הכחולה מחר')?.kind).not.toBe('propose')
    expect(run('דולי כתשובה אני חולה מחר')?.kind).not.toBe('propose')
  })

  it('says who is sick on a day, from status and dated sick days', () => {
    const d = data({
      workers: [
        { ...base.workers[0], status: 'sick', sickUntil: '2026-11-08' },
        { ...base.workers[1], constraints: [{ id: 'c1', when: 'dates', from: '2026-11-08', to: '2026-11-08', nightsOnly: false, note: 'מחלה' }] },
        { ...base.workers[2], constraints: [{ id: 'c2', when: 'dates', from: '2026-11-08', to: '2026-11-08', nightsOnly: false, note: 'חופש' }] },
        { ...base.workers[3], status: 'inactive' },
      ],
    })
    expect(run('מי חולה היום?', d)).toEqual({ kind: 'say', text: 'היום חולה אחד: דני לוי.' })
    expect(run('מי חולה', d)).toEqual({ kind: 'say', text: 'היום חולה אחד: דני לוי.' })
    expect(run('מי חולה מחר', d)).toEqual({ kind: 'say', text: 'מחר 2 חולים: דני לוי, יוסי כהן.' })
    expect(run('מי חולים מחרתיים', d)).toEqual({ kind: 'say', text: expect.stringMatching(/אין חולים\.$/) })
  })

  it('says who is free on a day, and sends anything more to Claude', () => {
    const d = data({
      workers: [
        { ...base.workers[0], status: 'sick', sickUntil: '2026-11-08' },
        ...base.workers.slice(1, 3),
        { ...base.workers[3], status: 'inactive' },
      ],
      shifts: [{ ...base.shifts[0], date: '2026-11-08', crew: [{ workerId: base.workers[1].id }] } as never],
    })
    const r = run('מי פנוי מחר', d)
    expect(r).toEqual({ kind: 'say', text: expect.stringMatching(/^מחר 1 פנויים|^מחר פנוי אחד: /) })
    if (r?.kind === 'say') expect(r.text).not.toMatch(/דני לוי|יוסי כהן/)
    expect(run('מי פנוי בערד מחר', d)).toBeNull()
    expect(run('מי פנוי ומי מחליף', d)).toBeNull()
  })

  it('"מי חולה" with more than a day still goes to Claude', () => {
    expect(run('מי חולה בערד 17')).toBeNull()
    expect(run('מי חולה ומי מחליף אותו מחר')).toBeNull()
    expect(run('תשלח לי דו״ח מי חולה היום')).toBeNull()
  })

  it('reads the daily report, free (2026-11-28)', () => {
    const empty = data({ workers: base.workers.map((x) => ({ ...x, mobilePhone: '0501234567', emergencyPhone1: '0507654321', certExpiry: { r1: '2027-01-01' } })) })
    for (const said of ['מה בדוח היומי', 'תקריא לי את הדוח היומי', 'דוח יומי', 'מה חסר למחר', 'יש בעיות מחר?'])
      expect(run(said, empty), said).toEqual({ kind: 'say', text: expect.stringContaining('נקי') })
    const d = data({
      workers: base.workers.map((x) => (x.id === 'w1' ? { ...x, status: 'sick' as const, sickUntil: '2026-11-09' } : x)),
      shifts: [{ id: 'x', date: '2026-11-08', shiftDefinitionId: 's1', location: 'ערד 17', jobDescription: 'בדיקה', crew: [{ workerId: 'w1' }], staffing: [{}] }],
    })
    expect(run('מה בדוח היומי', d)).toEqual({ kind: 'say', text: expect.stringContaining('מחר בערד 17: דני לוי במחלה') })
    expect(run('מה חסר בעבודה בערד 17')).toBeNull()
  })
})

describe('a team with shifts by hours (smart onboarding stage 2)', () => {
  const hourly = data({
    assistantExamples: [],
    shiftDefinitions: [
      { id: 'm', name: 'בוקר', requiredCertificationIds: [], startTime: '07:00', endTime: '15:00' },
      { id: 'e', name: 'ערב', requiredCertificationIds: [], startTime: '15:00', endTime: '23:00' },
    ],
  })
  it('"משמרת ערב" and "ערב" pick the evening type, free', () => {
    expect(job(run('תפתח משמרת ערב מחר בערד 17 החלפת אנטנה', hourly))).toMatchObject({ date: '2026-11-08', shiftKindId: 'e', location: 'ערד 17' })
    expect(job(run('תפתח עבודה בוקר מחר בערד 17 החלפת אנטנה', hourly))).toMatchObject({ shiftKindId: 'm' })
  })
  it('"בערב" with a prefix is a time of day, not the type', () => {
    expect(job(run('תפתח עבודה מחר בערב בערד 17 החלפת אנטנה', hourly))?.shiftKindId).not.toBe('e')
  })
})

// Templates, layer 1 (the owner, 2026-11-30; docs/spikes/voice-templates.md): values in any order,
// corrections inside the sentence (the last value of a kind wins), a start time, label words and filler.
describe('templates: corrections, start time and labels in one sentence', () => {
  const sick = (r: Local) => (r?.kind === 'propose' ? r.proposal.summary : r?.kind ?? null)
  it("the owner's example: corrected day, a time, any order", () => {
    expect(job(run('אני צריך את זה מחר, לא, אתה יודע מה, מחרתיים, עבודה בערד 17 בשעה 7, ביום, עם 2 מטפסים'))).toMatchObject({
      date: '2026-11-09',
      shiftKindId: 's1',
      location: 'ערד 17',
      startTime: '07:00',
      staffing: [{ count: 2, certificationIds: ['r1'] }],
    })
  })
  it('corrects a place, a kind and a count', () => {
    expect(job(run('תפתח עבודה מחר בערד 17, לא סליחה, במצפה רמון, לילה, 3 מטפסים, החלפת אנטנה'))).toMatchObject({ location: 'מצפה רמון', shiftKindId: 's2', jobDescription: 'החלפת אנטנה' })
    expect(job(run('תפתח עבודה במצפה רמון לילה, רגע, יום, שני מטפסים, מחר'))).toMatchObject({ shiftKindId: 's1', jobDescription: '', staffing: [{ count: 2, certificationIds: ['r1'] }] })
    expect(job(run('תפתח עבודה מחר במצפה רמון שני מטפסים לא שלושה מטפסים יום'))).toMatchObject({ staffing: [{ count: 3, certificationIds: ['r1'] }] })
  })
  it('"יום שני מטפסים" is a day job with two climbers, not Monday', () => {
    expect(job(run('תפתח עבודה מחרתיים ב-7 בבוקר במצפה רמון יום שני מטפסים החלפת אנטנה'))).toMatchObject({ date: '2026-11-09', shiftKindId: 's1', startTime: '07:00', staffing: [{ count: 2 }] })
  })
  it('reads the start time in words and in the evening, and keeps it in the read-back', () => {
    const r = run('תפתח עבודה מחר בשבע בערב במצפה רמון לילה שלושה מטפסים')
    expect(job(r)).toMatchObject({ startTime: '19:00', jobDescription: '' })
    expect(r?.kind === 'propose' && r.proposal.summary).toContain('משעה 19:00')
    expect(job(run('תפתח עבודה מחר במצפה רמון יום שני מטפסים בשעה 7 לא בשעה 8'))?.startTime).toBe('08:00')
    expect(job(run('תפתח עבודה מחר במצפה רמון יום שני מטפסים'))?.startTime).toBe('')
  })
  it('keeps the time when a detail is still asked for', () => {
    const r = run('תפתח עבודה מחר בשעה 6 במצפה רמון')
    expect(r).toMatchObject({ kind: 'ask', pending: { job: { startTime: '06:00' } } })
  })
  it('a date with its month, and filler, label words and verbs with ש', () => {
    expect(job(run('תפתח עבודה ב-7 לדצמבר בערד 17 יום שני מטפסים'))).toMatchObject({ date: '2026-12-07', shiftKindId: 's1' })
    expect(job(run('תוסיף עבודה ליום רביעי במצפה רמון לילה שלושה מטפסים מהות עבודה התקנת אנטנה'))).toMatchObject({ jobDescription: 'התקנת אנטנה', date: '2026-11-11' })
    expect(job(run('תוסיף עבודה מחר לילה המיקום של העבודה זה מצפה רמון שני מטפסים'))).toMatchObject({ location: 'מצפה רמון' })
    expect(run('אני רוצה שתפתח עבודה חדשה למחר בערד 17')).toMatchObject({ kind: 'ask' })
    expect(job(run('תקשיב תכניס עבודה להיום במצפה רמון לילה אנחנו נחליף אנטנה'))).toMatchObject({ date: '2026-11-07', jobDescription: 'נחליף אנטנה' })
  })
  it('corrects the day or the worker of a sickness', () => {
    expect(sick(run("משה תורג'מן חולה מחר לא סליחה מחרתיים"))).toContain('9.11')
    expect(sick(run('דני לוי חולה מחר, לא, אבי אלפסי'))).toMatch(/^אבי אלפסי חולה/)
  })
  it('anything not sure goes to Claude', () => {
    for (const said of [
      'תפתח עבודה מחר בערד 17 לא', // a correction with nothing after it
      'תפתח עבודה מחר בערד 17 לא יודע איזה סוג',
      'דני לוי לא חולה, תבטל לו את המחלה של מחר',
      'תפתח עבודה מחר בערד 17 ב-7 לדצמבר יום שני מטפסים', // two days, no correction
      'תפתח עבודה מחר בערד 17 במצפה רמון יום', // two places
      'תפתח עבודה מחר במצפה רמון יום בשעה 7 בשעה 9', // two times
      'דני לוי חולה מחר בשעה 7', // a time belongs only to a new job
      'תפתח עבודה מחר במצפה רמון יום שני מטפסים ואל תשבץ את יוסי',
    ])
      expect(run(said), said).toBeNull()
  })
  it('says why in the log', () => {
    const d = data()
    expect(whyNotFree('תפתח עבודה מחר בערד 17 לא', d, learn(d.assistantExamples, d), NOW).reason).toMatch(/^layer 1/)
  })
})

// Templates, layer 2: move a job that exists (the log, 2026-11-30).
describe('templates: move a job', () => {
  const S = (id: string, date: string, location: string, crew: string[] = []) =>
    ({ ...shift(id, date, location, crew.map((c) => [c, 'r1'] as [string, string]), ['r1']), jobDescription: 'התקנה של תורן' })
  const d = () => data({ shifts: [S('a', '2026-11-08', 'אילת אתר 123', ['w1']), S('b', '2026-11-08', 'ערד 17'), S('c', '2026-11-10', 'ערד 17')] })
  const edit = (r: Local) => (r?.kind === 'propose' ? r.proposal.editJobs : null)
  it('moves the one job that the day and place name, free', () => {
    for (const said of ['את העבודה של מחר באילת תעביר למחרתיים', 'תעביר את העבודה של מחר באילת למחרתיים', 'תזיז את העבודה באילת מחר ליום שני'])
      expect(edit(run(said, d())), said).toEqual([expect.objectContaining({ id: 'a', date: '2026-11-09', location: '', staffing: [] })])
    const r = run('את העבודה של מחר באילת תעביר למחרתיים', d())
    expect(r?.kind === 'propose' && r.proposal.summary).toBe('את העבודה באילת אתר 123 מחר אעביר ליום שני 9.11. העובדים עוברים איתה. לאשר, או שיש עוד תיקון?')
    expect(r?.kind === 'propose' && proposalErrors(r.proposal, d())).toEqual([])
    expect(edit(run('תעביר את העבודה בערד 17 של יום שלישי לרביעי', d()))).toEqual([expect.objectContaining({ id: 'c', date: '2026-11-11' })])
  })
  it('a waiting job goes into the calendar on that day', () => {
    const w = data({ pendingJobs: [{ id: 'p', location: 'מצפה רמון', jobDescription: 'בדיקה', staffing: [], reasonIds: [], createdAt: '2026-11-01T00:00:00.000Z' }] })
    const r = run('תעביר את העבודה במצפה רמון למחר', w)
    expect(edit(r)).toEqual([expect.objectContaining({ id: 'p', date: '2026-11-08' })])
    expect(r?.kind === 'propose' && r.proposal.summary).toContain('שמחכה לשיבוץ אכניס ליומן מחר')
  })
  it('says when there is no such job, or it is already on that day', () => {
    expect(run('תעביר את העבודה של מחר בדימונה 556 למחרתיים', d())).toEqual({ kind: 'say', text: expect.stringContaining('לא מצאתי עבודה בדימונה 556 מחר') })
    expect(run('תעביר את העבודה של מחר באילת למחר', d())).toEqual({ kind: 'say', text: expect.stringContaining('כבר מחר') })
  })
  it('anything more or unclear goes to Claude', () => {
    for (const said of [
      'תעביר את העבודה בערד 17 למחרתיים', // two jobs in ערד
      'תעביר את העבודה של מחר למחרתיים', // two jobs tomorrow
      'תעביר את העבודה של מחר באילת למחרתיים ותשבץ את יוסי',
      'תעביר את דני לעבודה של מחר באילת', // a worker, not a job
      'תעביר את העבודות של מחר למחרתיים',
      'תעביר את העבודה של מחר באילת', // where to?
      'תעביר את העבודה של מחר באילת למחרתיים לא בעצם לרביעי',
    ])
      expect(run(said, d()), said).toBeNull()
  })
})

// Templates, layer 2: workers named for a new job (the log, 2026-11-23, twice).
describe('templates: workers named for a new job', () => {
  it('puts them in the job, each in a place of his own, free', () => {
    const r = run('תקשיב יש לי מחר עבודה ביום באילת אתר 123 החלפת אנטנה אני צריך את אבי אלפסי שם ועוד שתי מטפסים')
    expect(job(r)).toMatchObject({ date: '2026-11-08', shiftKindId: 's1', crew: [{ workerId: 'w6' }], staffing: [{ count: 2, certificationIds: ['r1'] }, { count: 1, certificationIds: [] }] })
    expect(r?.kind === 'propose' && r.proposal.summary).toContain('עם אבי אלפסי, ועוד 2 טפסן')
    expect(r?.kind === 'propose' && proposalErrors(r.proposal, data())).toEqual([])
    expect(job(run('תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה עם דני ויוסי'))).toMatchObject({ crew: [{ workerId: 'w1' }, { workerId: 'w2' }], staffing: [{ count: 2 }] })
    expect(job(run('תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה עם דאני'))?.crew).toEqual([{ workerId: 'w1' }]) // a typo, by closeness
  })
  it('asks which when a name fits two workers', () => {
    const d = data({ workers: [...base.workers, w('w7', 'דני', 'כהן', ['r1'])] })
    expect(run('תפתח עבודה מחר לילה בערד 17 עם דני', d)).toMatchObject({ kind: 'which', question: 'למי התכוונת, דני לוי או דני כהן?' })
  })
  it('goes to Claude when it is not plain', () => {
    for (const said of [
      'תפתח עבודה מחר במצפה רמון יום שני מטפסים ואל תשבץ את יוסי',
      'תפתח עבודה מחר במצפה רמון יום בלי דני',
      'תפתח עבודה מחר במצפה רמון יום במקום דני',
      'תפתח עבודה מחר במצפה רמון יום עם דני ושני מטפסים', // is דני one of the two? Claude asks
      'תפתח עבודה במצפה רמון יום עם דני', // no day: a worker goes only into a dated job
      'תפתח עבודה מחר במצפה רמון יום דני חולה',
    ])
      expect(run(said), said).toBeNull()
  })
})

// Templates, layer 3: learned from repeats (2026-11-30).
describe('templates: words learned from repeats', () => {
  const said = (s: string, p: Parameters<typeof normalizeProposal>[0]) => ex(s, p)
  const d = data({
    assistantExamples: [
      ...JOB_EXAMPLES,
      said('יאללה תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה שני מטפסים', { jobs: [{ date: '2026-11-07', shiftKindId: 's2', location: 'אילת אתר 123', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 2 }] }] }),
      said('יאללה אלי חולה היום', { editWorkers: [{ workerId: 'w3', status: 'sick', sickUntil: '2026-11-06' }] }),
    ],
  })
  const L = learn(d.assistantExamples, d)
  it('a word said around confirmed requests of both kinds becomes filler', () => {
    expect([...(L.filler ?? [])]).toEqual(['יאללה'])
    expect(job(handleFree('תפתח עבודה מחר יאללה לילה במצפה רמון שני מטפסים', d, L, NOW))).toMatchObject({ location: 'מצפה רמון' })
  })
  it('never learns an action, a verb or a negation as filler', () => {
    const e = data({
      assistantExamples: [
        said('לא תפתח עבודה מחר לילה באילת אתר 123 החלפת אנטנה שני מטפסים', { jobs: [{ date: '2026-11-07', shiftKindId: 's2', location: 'אילת אתר 123', jobDescription: 'החלפת אנטנה', staffing: [{ certificationIds: ['r1'], count: 2 }] }] }),
        said('לא אלי חולה היום', { editWorkers: [{ workerId: 'w3', status: 'sick', sickUntil: '2026-11-06' }] }),
      ],
    })
    expect([...(learn(e.assistantExamples, e).filler ?? [])]).toEqual([])
  })
})

// Templates, layer 2, round 2 (the owner, 2026-11-30).
describe('templates: "רגע" is filler unless it corrects', () => {
  it('drops it when no value of its kind comes before', () => {
    expect(job(run('תפתח עבודה רגע מחר במצפה רמון לילה שני מטפסים'))).toMatchObject({ date: '2026-11-08', jobDescription: '' })
    expect(job(run('תפתח עבודה מחר במצפה רמון לילה שני מטפסים רגע'))).toMatchObject({ jobDescription: '' })
    expect(job(run('תפתח עבודה מחר במצפה רמון לילה רגע יום'))?.shiftKindId).toBe('s1') // still a correction
  })
})

describe('templates: absences, closing, a worker into a job', () => {
  const S = (id: string, date: string, location: string, kind: string, crew: string[] = []) => ({ ...shift(id, date, location, crew.map((c) => [c, 'r1'] as [string, string]), ['r1']), shiftDefinitionId: kind })
  const d = () => data({ shifts: [S('n', '2026-11-06', 'אילת אתר 123', 's2', ['w1']), S('t', '2026-11-08', 'ערד 17', 's1', ['w2']), S('x', '2026-11-07', 'מצפה רמון', 's1')] })
  const p = (r: Local) => (r?.kind === 'propose' ? r.proposal : null)
  it('an absence: kind, one day or a range, nights only', () => {
    expect(p(run('תכניס אילוץ דני לוי מחר בחופש'))?.addConstraints).toEqual([{ workerId: 'w1', from: '2026-11-08', to: '2026-11-08', nightsOnly: false, note: '', kind: 'vacation' }])
    expect(p(run('יוסי כהן במילואים מיום ראשון עד חמישי'))?.addConstraints).toEqual([expect.objectContaining({ workerId: 'w2', from: '2026-11-08', to: '2026-11-12', kind: 'reserve' })])
    expect(p(run('אלי פרץ לא יכול מחר'))?.addConstraints).toEqual([expect.objectContaining({ workerId: 'w3', kind: '', nightsOnly: false })])
    expect(p(run('רון מזרחי לא יכול מחר רק בלילות'))?.addConstraints).toEqual([expect.objectContaining({ workerId: 'w4', nightsOnly: true })])
    const r = p(run('יוסי כהן בחופש מחר', d()))
    expect(r?.summary).toBe('יוסי כהן בחופש מחר. שים לב, הוא משובץ בעבודה בערד 17 מחר. לאשר, או שיש עוד תיקון?')
    expect(proposalErrors(r!, d())).toEqual([])
  })
  it('closes the one open job, day or night, free', () => {
    const r = p(run('תסגור את העבודה של אתמול באילת, הסתיימה', d()))
    expect(r?.closeJobs).toEqual([{ shiftId: 'n', outcome: 'done', note: '', reasonIds: [] }])
    expect(p(run('העבודה באילת אתר 123 נדחתה', d()))?.closeJobs[0].outcome).toBe('postponed')
    expect(p(run('העבודה באילת אתר 123 בוצעה חלקית', d()))?.closeJobs[0].outcome).toBe('partial')
    expect(p(run('העבודה באילת אתר 123 לא בוצעה', d()))?.closeJobs[0].outcome).toBe('postponed')
    // A day job too, and "בוטלה" is its own status (not postponed).
    expect(p(run('תסגור את העבודה במצפה רמון, הסתיימה', d()))?.closeJobs).toEqual([{ shiftId: 'x', outcome: 'done', note: '', reasonIds: [] }])
    const c = p(run('העבודה באילת אתר 123 בוטלה', d()))
    expect(c?.closeJobs[0].outcome).toBe('cancelled')
    expect(c?.summary).toContain('כבוטלה')
    // A job in the future said to be cancelled is not a closing.
    expect(p(run('העבודה של מחר בערד 17 בוטלה', d()))?.closeJobs ?? []).toEqual([])
  })
  it('puts a worker into a job that exists', () => {
    const r = p(run('תשבץ את אלי פרץ לעבודה של מחר בערד 17', d()))
    expect(r?.setCrews).toEqual([{ shiftId: 't', crew: [{ workerId: 'w2' }, { workerId: 'w3' }] }])
    expect(r?.summary).toBe('אשבץ את אלי פרץ בעבודה בערד 17 מחר. לאשר, או שיש עוד תיקון?')
    expect(run('תשבץ את יוסי כהן לעבודה של מחר בערד 17', d())).toEqual({ kind: 'say', text: 'יוסי כהן כבר בעבודה בערד 17.' })
  })
  it('anything unclear goes to Claude', () => {
    for (const said of [
      'תזכור שאבי לא עושה לילות בכלל',
      'דני בחופש', // no day
      'דני ויוסי בחופש מחר', // two workers
      'תסגור את העבודה באילת', // how did it end?
      'תשבץ את אלי במקום יוסי לעבודה של מחר בערד 17',
      'תשבץ את אלי לעבודה', // which job?
    ])
      expect(run(said, d()), said).toBeNull()
  })
})

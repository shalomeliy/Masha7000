import { describe, expect, it } from 'vitest'
import { marksOf, newRequest, requestText, settingsRequestMail, withMarks } from './settingsRequests.js'

describe('settings requests', () => {
  const r = newRequest('a@b.co', 'להוסיף הגדרה')

  it('starts with no marks', () => {
    expect(r).toMatchObject({ received: false, decision: null, inWork: false })
    expect(requestText('  ')).toBeNull()
  })

  it('keeps only the marks it knows', () => {
    expect(marksOf({ received: true, decision: 'maybe', x: 1 })).toEqual({ received: true })
    expect(marksOf({ decision: 'rejected' })).toEqual({ decision: 'rejected' })
    expect(marksOf({ decision: null })).toEqual({ decision: null })
    expect(marksOf({ hello: 1 })).toBeNull()
    expect(marksOf(null)).toBeNull()
  })

  it('an answer counts as received, and only an approved request can be in work', () => {
    const approved = withMarks(r, { decision: 'approved' })
    expect(approved).toMatchObject({ received: true, decision: 'approved' })
    expect(withMarks(approved, { inWork: true }).inWork).toBe(true)
    expect(withMarks(withMarks(approved, { inWork: true }), { decision: 'rejected' }).inWork).toBe(false)
    expect(withMarks(r, { inWork: true }).inWork).toBe(false)
  })

  it('mails plain text to the owner with the sender as reply-to', () => {
    const m = settingsRequestMail(r, 'o@x.co', 'Shali <s@x.co>')
    expect(m).toMatchObject({ to: ['o@x.co'], reply_to: 'a@b.co' })
    expect(m.subject).toContain('בקשת הגדרות')
  })
})

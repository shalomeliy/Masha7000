import { afterEach, describe, expect, it } from 'vitest'
import { applyNickname, asksName, assistantName, callNames, nicknameError, nicknameOf, sayNickname, sharesWorkerName, stripCall } from './nickname'
import { pronounce } from './pronounce'
import type { AssistantNickname } from '../types/models'

const moshe: AssistantNickname = { id: '1', email: 'a@b.com', name: 'משה', say: 'Moshe', heard: ['מושה'] }

afterEach(() => applyNickname(null))

describe('assistant nickname', () => {
  it('checks the name: empty is Shali, 2-5 letters, nothing else', () => {
    expect(nicknameError('')).toBeNull()
    expect(nicknameError('משה')).toBeNull()
    expect(nicknameError("ג'ו")).toBeNull()
    expect(nicknameError('Joe Z')).toBeNull()
    expect(nicknameError('דניאל')).toBeNull()
    expect(nicknameError('יהונתן')).toBe('long')
    expect(nicknameError('מ')).toBe('short')
    expect(nicknameError('א'.repeat(6))).toBe('long')
    expect(nicknameError('משה!')).toBe('letters')
    expect(nicknameError('<b>')).toBe('letters')
  })

  it('belongs to one manager, by email in any case', () => {
    const list = [moshe, { ...moshe, id: '2', email: 'other@b.com', name: 'דוד' }]
    expect(nicknameOf(list, 'A@B.com')?.name).toBe('משה')
    expect(nicknameOf(list, 'nobody@b.com')).toBeUndefined()
    expect(nicknameOf([{ ...moshe, name: ' ' }], 'a@b.com')).toBeUndefined()
  })

  it('is Shali when none is set, and the nickname once applied', () => {
    expect(assistantName()).toBe('Shali')
    applyNickname(moshe)
    expect(assistantName()).toBe('משה')
    applyNickname({ ...moshe, name: 'משה!' })
    expect(assistantName()).toBe('Shali')
    applyNickname({ ...moshe, name: 'אברהמי' }) // a long one saved before the 5-letter limit
    expect(assistantName()).toBe('Shali')
  })

  it('takes the name off the start of a request, never from the middle', () => {
    applyNickname(moshe)
    expect(stripCall('משה, מי פנוי מחר')).toEqual({ called: true, rest: 'מי פנוי מחר', onlyName: false })
    expect(stripCall('משה מי פנוי מחר').rest).toBe('מי פנוי מחר')
    expect(stripCall('מושה מי פנוי מחר').rest).toBe('מי פנוי מחר') // as speech recognition heard it
    expect(stripCall('Shali, מי פנוי מחר').rest).toBe('מי פנוי מחר')
    expect(stripCall('שעלי מי פנוי מחר').rest).toBe('מי פנוי מחר')
    expect(stripCall('תשבץ את משה מחר')).toEqual({ called: false, rest: 'תשבץ את משה מחר', onlyName: false })
    expect(stripCall('משהו לא עובד').called).toBe(false)
    expect(stripCall('שלי יש מחר עבודה').called).toBe(false)
  })

  it('the name alone is only a call, nothing to do', () => {
    applyNickname(moshe)
    expect(stripCall('משה')).toEqual({ called: true, rest: '', onlyName: true })
    expect(stripCall('משה?').onlyName).toBe(true)
  })

  it('a worker with the same first name: only with a comma is it a call', () => {
    applyNickname(moshe)
    const workers = ['משה', 'דני']
    expect(stripCall('משה חולה מחר', workers)).toEqual({ called: false, rest: 'משה חולה מחר', onlyName: false })
    expect(stripCall('משה, מי פנוי מחר', workers).rest).toBe('מי פנוי מחר')
    expect(sharesWorkerName('משה', workers)).toBe(true)
    expect(sharesWorkerName('יוסי', workers)).toBe(false)
  })

  it('without a nickname, only Shali calls', () => {
    expect(callNames()).not.toContain('משה')
    expect(stripCall('משה, מי פנוי').called).toBe(false)
  })

  it('answers "what is your name" free', () => {
    expect(asksName('מה השם שלך?')).toBe(true)
    expect(asksName('איך קוראים לך')).toBe(true)
    expect(asksName('מה השם של העובד החדש')).toBe(false)
  })

  it('says the nickname the way the manager picked, as a whole word only', () => {
    applyNickname(moshe)
    expect(sayNickname('אני משה, מה צריך?')).toBe('אני Moshe, מה צריך?')
    expect(sayNickname('יש משהו')).toBe('יש משהו')
    expect(pronounce('אני משה.')).toBe('אני Moshe.')
    applyNickname({ ...moshe, say: 'משה' })
    expect(sayNickname('אני משה')).toBe('אני משה')
  })
})

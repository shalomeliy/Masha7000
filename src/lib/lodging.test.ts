import { describe, expect, it } from 'vitest'
import { lodgingLine } from '../../api/_lib/calendarFeed'
import { cleanLodging, lodgingOf, lodgingProblems, lodgingText } from './lodging'

describe('lodging', () => {
  it('a job that never used it is "not confirmed" with no place', () => {
    expect(lodgingOf({})).toEqual({ place: '', approved: false })
    expect(lodgingText({})).toBe('עדיין לא אושרה')
    expect(lodgingProblems({})).toEqual(['אין מקום לינה', 'הלינה עוד לא אושרה'])
  })

  it('names the place and the state', () => {
    expect(lodgingText({ lodging: { place: 'מלון דן', approved: true } })).toBe('מלון דן, אושרה')
    expect(lodgingText({ lodging: { place: 'בסיס צפון', approved: false } })).toBe('בסיס צפון, עדיין לא אושרה')
    expect(lodgingProblems({ lodging: { place: 'מלון דן', approved: true } })).toEqual([])
  })

  it('saves nothing when empty, and trims the place', () => {
    expect(cleanLodging(undefined)).toBeUndefined()
    expect(cleanLodging({ place: '  ', approved: false })).toBeUndefined()
    expect(cleanLodging({ place: '  מלון   דן ', approved: false })).toEqual({ place: 'מלון דן', approved: false })
    expect(cleanLodging({ place: '', approved: true })).toEqual({ place: '', approved: true })
  })

  it('the calendar feed says the same words as the app (the server keeps its own copy)', () => {
    for (const l of [undefined, { place: '', approved: false }, { place: 'מלון דן', approved: true }, { place: 'בסיס צפון', approved: false }]) {
      expect(lodgingLine(l)).toBe(`לינה: ${lodgingText({ lodging: l })}`)
    }
  })
})

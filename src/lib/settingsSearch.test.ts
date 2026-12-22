import { describe, expect, it } from 'vitest'
import { matchesSearch } from './settingsSearch'

describe('matchesSearch', () => {
  const report = 'דוח יומי שליחה אוטומטית של חוסרים ובעיות למחר: הפעלה, שעה ותדירות דו"ח מייל'

  it('finds a word anywhere in the text', () => {
    expect(matchesSearch('דוח', report)).toBe(true)
    expect(matchesSearch('מייל', report)).toBe(true)
  })

  it('needs every typed word, in any order', () => {
    expect(matchesSearch('יומי דוח', report)).toBe(true)
    expect(matchesSearch('דוח שבועי', report)).toBe(false)
  })

  it('ignores case, quotes and extra spaces', () => {
    expect(matchesSearch('  דו"ח  ', report)).toBe(true)
    expect(matchesSearch('API', 'גישת api מפתחות')).toBe(true)
  })

  it('finds a word that has a Hebrew prefix letter, but not a short word by accident', () => {
    expect(matchesSearch('בדוח', report)).toBe(true)
    expect(matchesSearch('מגיבוי', 'גיבוי ושחזור')).toBe(true)
    expect(matchesSearch('בא', 'גיבוי ושחזור')).toBe(false)
  })

  it('matches nothing for an empty search or a word that is not there', () => {
    expect(matchesSearch('', report)).toBe(false)
    expect(matchesSearch('   ', report)).toBe(false)
    expect(matchesSearch('קפה', report)).toBe(false)
  })
})

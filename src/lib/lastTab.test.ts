import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recalledTab, rememberTab } from './lastTab'

const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('last tab', () => {
  it('returns the kept tab', () => {
    rememberTab('workers')
    expect(recalledTab(() => true)).toBe('workers')
  })
  it('returns null when nothing is kept', () => {
    expect(recalledTab(() => true)).toBeNull()
  })
  it('ignores a tab that is not allowed now', () => {
    rememberTab('voice')
    expect(recalledTab((t) => t !== 'voice')).toBeNull()
  })
  it('ignores junk', () => {
    kept.set('lastTab', 'nonsense')
    expect(recalledTab(() => true)).toBeNull()
  })
})

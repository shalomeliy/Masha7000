import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { micOffOn, micTap, setMicOff } from './micOff'

// The tests run without a browser: a small stand-in for this device's storage.
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('microphone off', () => {
  it('is on (the microphone works) until the manager turns it off, and stays per phone', () => {
    expect(micOffOn()).toBe(false)
    setMicOff(true)
    expect(micOffOn()).toBe(true)
    setMicOff(false)
    expect(micOffOn()).toBe(false)
  })

  it('a tap on the microphone opens the typing line while it is off', () => {
    expect(micTap(false, true)).toBe('listen')
    expect(micTap(true, true)).toBe('type')
    expect(micTap(false, false)).toBe('type')
  })
})

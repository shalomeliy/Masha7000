import { describe, expect, it } from 'vitest'
import { firestoreKv } from './kvFirestore.js'

// Contract of the Firestore store against the Firestore emulator (the same checks as spikes/firestore-kv,
// which passed in Tel Aviv). Skipped unless FIRESTORE_EMULATOR_HOST is set, so CI and a plain `npm test` skip it.
// Run: npx firebase-tools emulators:exec --only firestore --project demo-kv "npx vitest run api/_lib/kvFirestore.test.ts"
const on = !!process.env.FIRESTORE_EMULATOR_HOST
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe.skipIf(!on)('Firestore store (emulator)', () => {
  const kv = firestoreKv('(default)')
  const k = `t:${Date.now()}:`

  it('get, set, expiry, del', async () => {
    await kv.set(k + 's', 'hello')
    expect(await kv.get(k + 's')).toBe('hello')
    await kv.set(k + 'e', 'soon', 1)
    expect(await kv.get(k + 'e')).toBe('soon')
    await sleep(1100)
    expect(await kv.get(k + 'e')).toBeNull()
    await kv.del(k + 's')
    expect(await kv.get(k + 's')).toBeNull()
  })

  it('sets', async () => {
    await kv.add(k + 'set', 'a@x.com')
    await kv.add(k + 'set', 'b@x.com')
    await kv.add(k + 'set', 'a@x.com')
    expect((await kv.members(k + 'set')).sort()).toEqual(['a@x.com', 'b@x.com'])
    expect(await kv.isMember(k + 'set', 'b@x.com')).toBe(true)
    expect(await kv.isMember(k + 'set', 'c@x.com')).toBe(false)
    await kv.remove(k + 'set', 'a@x.com')
    expect(await kv.members(k + 'set')).toEqual(['b@x.com'])
    await kv.del(k + 'set')
    expect(await kv.members(k + 'set')).toEqual([])
  })

  it('a one-time code raced 20 times is taken once, and again after it expired', async () => {
    const wins = await Promise.all(Array.from({ length: 20 }, () => kv.claim(k + 'claim', 120)))
    expect(wins.filter(Boolean)).toHaveLength(1)
    expect(await kv.claim(k + 'claim', 120)).toBe(false)
    await kv.claim(k + 'claim2', 1)
    await sleep(1100)
    expect(await kv.claim(k + 'claim2', 60)).toBe(true)
    expect(await kv.setNew(k + 'first', 'A', 60)).toBe('OK')
    expect(await kv.setNew(k + 'first', 'B', 60)).toBeNull()
    expect(await kv.get(k + 'first')).toBe('A')
  })

  it('counters add up under a race and keep their expiry', async () => {
    await Promise.all(Array.from({ length: 30 }, () => kv.incrBy(k + 'n', 1, 60)))
    expect(await kv.get(k + 'n')).toBe('30')
    expect(await kv.incrBy(k + 'n', 12.4)).toBe(42)
    await kv.incrBy(k + 'short', 1, 1)
    await sleep(1100)
    expect(await kv.get(k + 'short')).toBeNull()
    await kv.expire(k + 'never-made', 60)
    expect(await kv.get(k + 'never-made')).toBeNull()
  })

  it('lists are newest first and trimmed', async () => {
    for (let i = 0; i < 25; i++) await kv.pushKeep(k + 'list', `item${i}`, 20)
    const l = await kv.list(k + 'list', 50)
    expect(l.slice(0, 2)).toEqual(['item24', 'item23'])
    expect(l.length).toBeGreaterThanOrEqual(20)
    expect(l.length).toBeLessThanOrEqual(22)
    expect(await kv.list(k + 'list', 3)).toHaveLength(3)
  })

  it('holds a 90 KB audio value', async () => {
    const audio = 'x'.repeat(90_000)
    await kv.set(k + 'audio', audio, 60)
    expect(await kv.get(k + 'audio')).toBe(audio)
  })
}, 30_000)

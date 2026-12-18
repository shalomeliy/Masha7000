import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuditEntry } from './audit.js'
import type { Env } from './env.js'
import { ALERT_EVENTS, alertMail, alertOwner, isAlert } from './securityAlert.js'

// In-memory counters standing in for the store, so the flood limits can be tried for real.
const counters = new Map<string, number>()
vi.mock('./kv.js', async (orig) => {
  const real = await orig<typeof import('./kv.js')>()
  return { ...real, kv: { ...real.kv, incr: async (_e: Env, key: string) => { counters.set(key, (counters.get(key) ?? 0) + 1); return counters.get(key)! } } }
})

const env = { ownerEmail: 'boss@x.com', sessionKey: 'k' } as unknown as Env
const entry = (event: AuditEntry['event'], over: Partial<AuditEntry> = {}): AuditEntry => ({ at: '2026-12-18T01:00:00.000Z', event, email: 'a@x.com', ip: '1.2.3.x', ...over })
const ok = () => vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))

beforeEach(() => { counters.clear(); process.env.RESEND_API_KEY = 'rk' })
afterEach(() => { delete process.env.RESEND_API_KEY; delete process.env.FEEDBACK_TO })

describe('which events send mail', () => {
  it('only the listed events, never ordinary sign-ins or correct codes', () => {
    for (const e of Object.keys(ALERT_EVENTS) as AuditEntry['event'][]) expect(isAlert(entry(e), 'boss@x.com'), e).toBe(true)
    for (const e of ['signin', 'mfa-ok', 'mfa-wrong', 'logout-all', 'drive-connect', 'access-remove'] as const) expect(isAlert(entry(e), 'boss@x.com'), e).toBe(false)
  })
  it('no mail when the owner himself makes a key or adds access, but yes for anyone else', () => {
    expect(isAlert(entry('apikey-create', { email: 'BOSS@x.com' }), 'boss@x.com')).toBe(false)
    expect(isAlert(entry('access-add', { email: 'boss@x.com' }), 'boss@x.com')).toBe(false)
    expect(isAlert(entry('apikey-create', { email: 'dep@x.com' }), 'boss@x.com')).toBe(true)
    expect(isAlert(entry('mfa-locked', { email: 'boss@x.com' }), 'boss@x.com')).toBe(true)
  })
})

describe('the mail', () => {
  it('is plain text with the event, time, shortened address and user, and nothing secret', () => {
    const m = alertMail(entry('mfa-locked', { target: 'x' }), 'to@x.com', 'f@x.com')
    expect(m).not.toHaveProperty('html')
    expect(m.to).toEqual(['to@x.com'])
    expect(m.subject).toContain(ALERT_EVENTS['mfa-locked'])
    expect(m.text).toContain('2026-12-18T01:00:00.000Z')
    expect(m.text).toContain('1.2.3.x')
    expect(m.text).toContain('a@x.com')
  })
  it('carries nothing but the entry: sentinel secrets never appear', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const m = alertMail(entry('signin-refused'), 'to@x.com', 'f@x.com')
    for (const secret of ['SECRET-TOKEN', '123456', '__Host-session', 'rk']) expect(JSON.stringify(m)).not.toContain(secret)
    spy.mockRestore()
  })
})

describe('sending', () => {
  it('one listed event makes exactly one Resend request with the key; an unlisted one makes none', async () => {
    const f = ok()
    expect(await alertOwner(env, entry('mfa-locked'), f as unknown as typeof fetch)).toBe(true)
    expect(f).toHaveBeenCalledTimes(1)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    expect(init.headers.Authorization).toBe('Bearer rk')
    const g = ok()
    expect(await alertOwner(env, entry('signin'), g as unknown as typeof fetch)).toBe(false)
    expect(g).not.toHaveBeenCalled()
  })
  it('sends to FEEDBACK_TO when set', async () => {
    process.env.FEEDBACK_TO = 'me@x.com'
    const f = ok()
    await alertOwner(env, entry('mfa-locked'), f as unknown as typeof fetch)
    expect(JSON.parse(f.mock.calls[0][1].body).to).toEqual(['me@x.com'])
  })
  it('no key, no mail', async () => {
    delete process.env.RESEND_API_KEY
    const f = ok()
    expect(await alertOwner(env, entry('mfa-locked'), f as unknown as typeof fetch)).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })
  it('a second event of the same type within the window sends nothing, another type still does', async () => {
    const f = ok()
    await alertOwner(env, entry('mfa-locked'), f as unknown as typeof fetch)
    await alertOwner(env, entry('mfa-locked'), f as unknown as typeof fetch)
    expect(f).toHaveBeenCalledTimes(1)
    await alertOwner(env, entry('recovery-used'), f as unknown as typeof fetch)
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('the 21st mail of a day is not sent', async () => {
    const f = ok()
    const types = Object.keys(ALERT_EVENTS) as AuditEntry['event'][]
    // 6 types x the per-type window allows 1 each, so spread over distinct windows by clearing only the type counters.
    let sent = 0
    for (let i = 0; i < 25; i++) {
      for (const k of [...counters.keys()]) if (k.includes('alertType')) counters.delete(k)
      if (await alertOwner(env, entry(types[i % types.length]), f as unknown as typeof fetch)) sent++
    }
    expect(sent).toBe(20)
  })
  it('a Resend refusal or a network error returns false and throws nothing', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await alertOwner(env, entry('mfa-locked'), vi.fn().mockResolvedValue(new Response('no', { status: 422 })) as unknown as typeof fetch)).toBe(false)
    counters.clear()
    expect(await alertOwner(env, entry('mfa-locked'), vi.fn().mockRejectedValue(new Error('down')) as unknown as typeof fetch)).toBe(false)
    spy.mockRestore()
  })
})

describe('audit() with the alert wired in', () => {
  it('still logs and returns when the mail cannot be sent', async () => {
    const pushed: unknown[] = []
    vi.resetModules()
    vi.doMock('./kv.js', async (orig) => {
      const real = await orig<typeof import('./kv.js')>()
      return { ...real, kv: { ...real.kv, pushKeep: async (...a: unknown[]) => { pushed.push(a) }, incr: async () => 1 } }
    })
    const realFetch = globalThis.fetch
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('down')) as unknown as typeof fetch
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { audit } = await import('./audit.js')
      const e = { ownerEmail: 'boss@x.com', sessionKey: Buffer.alloc(32, 7).toString('base64') } as unknown as Env
      await expect(audit(e, null, 'mfa-locked', { email: 'a@x.com' })).resolves.toBeUndefined()
      expect(pushed).toHaveLength(1)
    } finally {
      globalThis.fetch = realFetch
      spy.mockRestore()
      vi.doUnmock('./kv.js')
    }
  })
})

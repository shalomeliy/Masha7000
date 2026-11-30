import { describe, expect, it } from 'vitest'
import { mockAssistantStream } from './assistantMock.js'
import { assertPaidCallAllowed, onCloudRun, onVercel } from './spendGuard.js'
import { runAssistant } from './assistant.js'

async function lines(stream: ReadableStream<Uint8Array>) {
  const text = await new Response(stream).text()
  return text.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)
}

describe('spend guard', () => {
  it('allows paid calls only on Vercel', () => {
    expect(onVercel({ VERCEL: '1' })).toBe(true)
    expect(onVercel({})).toBe(false)
    expect(() => assertPaidCallAllowed({})).toThrow(/blocked outside Vercel/)
    expect(() => assertPaidCallAllowed({ VERCEL: '1' })).not.toThrow()
  })

  it("allows the app's Cloud Run service only with all three marks", () => {
    const run = { K_SERVICE: 'masha7000', K_REVISION: 'masha7000-00001', MASHA_HOST: 'cloudrun' }
    expect(onCloudRun(run)).toBe(true)
    expect(() => assertPaidCallAllowed(run)).not.toThrow()
    expect(onCloudRun({ K_SERVICE: 'x', K_REVISION: 'y' })).toBe(false) // someone else's Cloud Run / a lookalike
    expect(onCloudRun({ MASHA_HOST: 'cloudrun' })).toBe(false) // the mark alone, as on this machine
    expect(() => assertPaidCallAllowed({ MASHA_HOST: 'cloudrun', K_SERVICE: 'x' })).toThrow(/blocked outside Vercel/)
  })

  it('is blocked on this machine right now', () => {
    expect(onCloudRun()).toBe(false)
    expect(onVercel()).toBe(false)
  })

  it('stops the real assistant before any request on this machine, even with a key', async () => {
    const r = await runAssistant('sk-ant-fake', [{ role: 'user', content: 'שלום' }], { workers: [] })
    expect(r).toEqual({ ok: false, reason: 'no-key' })
  })
})

describe('mock assistant', () => {
  it('streams an early line and a spoken answer, like the real one', async () => {
    const [early, last] = await lines(mockAssistantStream([{ role: 'user', content: 'מי עובד מחר?' }]))
    expect(String(early.early)).toContain('מצב בדיקה')
    const reply = last.reply as { call: { name: string; input: { text: string } } }
    expect(reply.call.name).toBe('answer')
    expect(reply.call.input.text).toContain('מי עובד מחר?')
  })
})

describe('manual local test', () => {
  it('lets only the owner switch through, never the default path', async () => {
    // Default (as Claude, tests and scripts call it): blocked before any request.
    expect(await runAssistant('sk-ant-fake', [{ role: 'user', content: 'x' }], {})).toEqual({ ok: false, reason: 'no-key' })
  })
})

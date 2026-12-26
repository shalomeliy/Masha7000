import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The assistant turn against a stand-in for the Anthropic SDK (nothing leaves this machine, the real key is never used):
// one normal answer and the real ways the model side fails. The timeout is in assistantDeadline.test.ts.
// Whatever happens, the turn ends in a named reason and nothing is saved by the server.

const mode = vi.hoisted(() => ({ next: 'ok' as 'ok' | 'down' | 'credit' | 'auth' | 'refusal' }))

vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {}
  class AuthenticationError extends APIError {}
  class PermissionDeniedError extends APIError {}
  const message = (over: object) => ({ stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [], ...over })
  class Anthropic {
    static APIError = APIError
    static AuthenticationError = AuthenticationError
    static PermissionDeniedError = PermissionDeniedError
    messages = {
      stream: () => {
        const fail = (e: Error) => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(e) }), finalMessage: () => Promise.reject(e) })
        if (mode.next === 'down') return fail(new APIError('503 service unavailable'))
        if (mode.next === 'credit') return fail(new APIError('Your credit balance is too low'))
        if (mode.next === 'auth') return fail(new AuthenticationError('invalid x-api-key'))
        const done = { [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) }
        const reply = mode.next === 'refusal' ? message({ stop_reason: 'refusal' }) : message({ content: [{ type: 'tool_use', id: 't1', name: 'answer', input: { text: 'דנה כהן חולה עד 24.12' } }] })
        return { ...done, finalMessage: async () => reply }
      },
    }
  }
  return { default: Anthropic }
})

const { runAssistant } = await import('./assistant.js')
const turn = () => runAssistant('fake-key', [{ role: 'user', content: 'מי חולה היום?' }], { workers: [] })

describe('assistant: normal turn and real failures', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL', '1') // paid calls are only allowed on Vercel (spendGuard); the SDK here is a stand-in
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mode.next = 'ok'
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('NORMAL: the model answers with one tool call, which comes back as the reply', async () => {
    const r = await turn()
    expect(r).toMatchObject({ ok: true, call: { name: 'answer', input: { text: 'דנה כהן חולה עד 24.12' } } })
  })

  it('FAILURE: the model is down (503): reason "failed", no crash', async () => {
    mode.next = 'down'
    expect(await turn()).toEqual({ ok: false, reason: 'failed' })
  })

  it('FAILURE: the account is out of credit: reason "no-credit", said as such', async () => {
    mode.next = 'credit'
    expect(await turn()).toEqual({ ok: false, reason: 'no-credit' })
  })

  it('FAILURE: the key is refused: reason "no-key"', async () => {
    mode.next = 'auth'
    expect(await turn()).toEqual({ ok: false, reason: 'no-key' })
  })

  it('FAILURE: the model refuses to answer: reason "refused"', async () => {
    mode.next = 'refusal'
    expect(await turn()).toEqual({ ok: false, reason: 'refused' })
  })

  it('FAILURE: off Vercel nothing is sent at all (the real key can never be spent from this machine)', async () => {
    vi.stubEnv('VERCEL', '')
    expect(await turn()).toEqual({ ok: false, reason: 'no-key' })
  })
})

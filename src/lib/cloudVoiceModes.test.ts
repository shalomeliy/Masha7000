import { afterEach, describe, expect, it, vi } from 'vitest'

// One voice per answer (owner, 2026-11-30: Shali spoke one answer in two voices).
vi.mock('./aiConsent.js', () => ({ hasAiConsent: () => true }))
const logged: string[] = []
vi.mock('./voiceLog.js', () => ({ vlog: (e: string) => logged.push(e) }))

class FakeAudio {
  src = ''
  error = null
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  play() {
    if (this.src.startsWith('blob:')) setTimeout(() => this.onended?.(), 0)
    return Promise.resolve()
  }
  pause() {}
}

function fakeServer(firstEngine: string) {
  const asked: { text: string; mode: string }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { text: string; mode: string }
      asked.push(body)
      const engine = body.mode === 'chirp' ? 'chirp' : asked.length === 1 ? firstEngine : 'vertex'
      return new Response(new Blob(['x']), { headers: { 'Content-Type': 'audio/wav', 'X-Voice-Engine': engine } })
    }),
  )
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  return asked
}

const ANSWER = 'מצאתי שני עובדים פנויים ביום שלישי, דני ויוסי. שניהם עם הסמכה בתוקף ויכולים לצאת לאילת. לשבץ את שניהם?'

async function speak() {
  vi.resetModules()
  const { speakCloud } = await import('./cloudVoice')
  logged.length = 0
  await new Promise<void>((done) => speakCloud(ANSWER, 'Charon', 1, done, () => done()))
  return logged.join(' | ')
}

afterEach(() => vi.unstubAllGlobals())

describe('cloud voice: one voice per answer', () => {
  it('asks the first piece as lead, the rest as patient, and logs who spoke each', async () => {
    const asked = fakeServer('vertex')
    const log = await speak()
    expect(asked[0].mode).toBe('lead')
    expect(asked.slice(1).every((a) => a.mode === 'patient')).toBe(true)
    expect(log).toContain('playing piece 0 (vertex)')
  })

  it('when the first piece came from Chirp, the rest is asked from Chirp too', async () => {
    const asked = fakeServer('chirp')
    const log = await speak()
    const pieces = asked.length
    const rechirped = asked.filter((a) => a.mode === 'chirp').map((a) => a.text)
    expect(rechirped.length).toBeGreaterThan(0)
    expect(log).toContain('playing piece 0 (chirp)')
    expect(log).not.toMatch(/playing piece [1-9] \(vertex\)/)
    expect(pieces).toBeGreaterThan(2)
  })
})

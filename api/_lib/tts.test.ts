import { describe, expect, it, vi } from 'vitest'
import { CACHE_MAX_CHARS, cacheTarget, CLOUD_VOICES as SERVER_VOICES, keepVoice, readCachedVoice, readTtsRequest, speakBest, synthesize, takeChars, ttsMonthlyLimit, voiceEngine } from './tts.js'
import { CLOUD_VOICES as APP_VOICES } from '../../src/lib/cloudVoice.js'
import { kv } from './kv.js'
import type { Env } from './env.js'

describe('cloud voice (server)', () => {
  it('accepts a sentence with a known voice; else the default voice and rate 1; refuses empty or too long', () => {
    expect(readTtsRequest({ text: ' שלום ', voice: 'Charon', rate: 1.25 })).toEqual({ text: 'שלום', voice: 'Charon', rate: 1.25, mode: 'lead' })
    expect(readTtsRequest({ text: 'שלום', voice: 'Bogus', rate: 9 })).toEqual({ text: 'שלום', voice: 'Sadaltager', rate: 1, mode: 'lead' })
    expect(readTtsRequest({ text: 'שלום', mode: 'patient' })?.mode).toBe('patient')
    expect(readTtsRequest({ text: 'שלום', mode: 'chirp' })?.mode).toBe('chirp')
    expect(readTtsRequest({ text: 'שלום', mode: 'other' })?.mode).toBe('lead')
    expect(readTtsRequest({ text: '' })).toBeNull()
    expect(readTtsRequest({ text: 'א'.repeat(601) })).toBeNull()
    expect(readTtsRequest(null)).toBeNull()
  })

  it('offers the same voices as the app', () => {
    expect([...SERVER_VOICES]).toEqual([...APP_VOICES])
  })

  it('stops the month at 900,000 characters by default', async () => {
    expect(ttsMonthlyLimit({})).toBe(900_000)
    expect(ttsMonthlyLimit({ TTS_MONTHLY_CHARS: '1000' })).toBe(1000)
    let used = 0
    vi.spyOn(kv, 'incrBy').mockImplementation(async (_e, _k, by) => (used += by))
    vi.spyOn(kv, 'expire').mockResolvedValue(undefined as never)
    const env = {} as Env
    expect(await takeChars(env, 600, new Date(), { TTS_MONTHLY_CHARS: '1000' })).toBe(true)
    expect(await takeChars(env, 400, new Date(), { TTS_MONTHLY_CHARS: '1000' })).toBe(true)
    expect(await takeChars(env, 1, new Date(), { TTS_MONTHLY_CHARS: '1000' })).toBe(false)
    vi.restoreAllMocks()
  })

  it('asks Google for the Hebrew Chirp 3 HD voice as MP3 and throws on a refusal', async () => {
    const calls: { url: string; body: unknown; key: string | null }[] = []
    const ok = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('X-Goog-Api-Key') })
      return new Response(JSON.stringify({ audioContent: Buffer.from('mp3').toString('base64') }))
    }) as unknown as typeof fetch
    const bytes = await synthesize('k', { text: 'שלום', voice: 'Charon', rate: 1 }, ok)
    expect(Buffer.from(bytes).toString()).toBe('mp3')
    expect(calls[0].key).toBe('k')
    expect(calls[0].body).toMatchObject({ voice: { languageCode: 'he-IL', name: 'he-IL-Chirp3-HD-Charon' }, audioConfig: { audioEncoding: 'MP3' } })
    const no = (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch
    await expect(synthesize('k', { text: 'x', voice: 'Charon', rate: 1 }, no)).rejects.toThrow('429')
  })
})

describe('Shali speaks with Gemini, Chirp when it cannot', () => {
  const req = { text: 'שלום', voice: 'Charon' as const, rate: 1, mode: 'lead' as const }
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(20)]).toString('base64')
  const fake = (gemini: 'ok' | 'fail') => {
    const seen: string[] = []
    const f = (async (url: string, init: RequestInit) => {
      seen.push(url)
      if (url.includes('generativelanguage')) {
        if (gemini === 'fail') return new Response('quota', { status: 429 })
        const text = (JSON.parse(String(init.body)) as { contents: { parts: { text: string }[] }[] }).contents[0].parts[0].text
        seen.push(`said:${text}`)
        seen.push(`voice:${JSON.stringify((JSON.parse(String(init.body)) as { generationConfig: unknown }).generationConfig)}`)
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: wav } }] } }] }))
      }
      return new Response(JSON.stringify({ audioContent: Buffer.from('mp3').toString('base64') }))
    }) as unknown as typeof fetch
    return { f, seen }
  }
  const g = { geminiKey: 'g' }

  it('is on only with a Gemini key, and TTS_ENGINE=chirp turns it off', () => {
    expect(voiceEngine({})).toBeNull()
    expect(voiceEngine({ GEMINI_API_KEY: 'g' })).toEqual(g)
    expect(voiceEngine({ GEMINI_API_KEY: 'g', TTS_ENGINE: 'chirp' })).toBeNull()
  })

  it('reads the plain text with Gemini as WAV, without asking Dicta for niqqud (owner, 2026-11-23)', async () => {
    const { f, seen } = fake('ok')
    const r = await speakBest('k', req, g, f)
    expect(r).toMatchObject({ engine: 'gemini', type: 'audio/wav' })
    expect(seen).toContain('said:שלום')
    expect(seen.some((x) => x.startsWith('voice:') && x.includes('Charon'))).toBe(true) // the "ענן" voice the manager picked
    expect(seen.some((u) => u.includes('dicta'))).toBe(false)
  })

  it('falls back to Chirp (MP3) when Gemini refuses, and uses Chirp alone without a Gemini key', async () => {
    expect(await speakBest('k', req, g, fake('fail').f)).toMatchObject({ engine: 'chirp', type: 'audio/mpeg' })
    const { f, seen } = fake('ok')
    expect((await speakBest('k', req, null, f)).engine).toBe('chirp')
    expect(seen.some((u) => u.includes('dicta') || u.includes('generativelanguage'))).toBe(false)
  })
})

describe('a sentence said before is not paid for again', () => {
  const env = { sessionKey: Buffer.alloc(32, 7).toString('base64') } as Env
  const req = { text: 'רגע, בודק.', voice: 'Charon' as const, rate: 1, mode: 'lead' as const }
  const audio = { bytes: new Uint8Array([82, 73, 70, 70, 1, 2]), type: 'audio/wav' }

  it('keeps the audio sealed and gives it back for the same engine, voice and text only', async () => {
    const store = new Map<string, string>()
    vi.spyOn(kv, 'get').mockImplementation(async (_e, k) => store.get(k) ?? null)
    vi.spyOn(kv, 'set').mockImplementation(async (_e, k, v) => void store.set(k, v) as never)
    const expire = vi.spyOn(kv, 'expire').mockResolvedValue(undefined as never)
    const target = cacheTarget(req, {})
    expect(await readCachedVoice(env, req, target)).toBeNull()
    await keepVoice(env, req, target, { ...audio, engine: 'gemini' })
    expect([...store.values()][0]).not.toContain('רגע')
    const back = await readCachedVoice(env, req, target)
    expect(back?.type).toBe('audio/wav')
    expect([...(back?.bytes ?? [])]).toEqual([...audio.bytes])
    expect(expire).toHaveBeenCalledWith(env, expect.stringMatching(/^tts-cache:/), 30 * 86_400)
    expect(await readCachedVoice(env, req, cacheTarget({ ...req, voice: 'Achird' }, {}))).toBeNull()
    expect(await readCachedVoice(env, { ...req, text: 'אחר' }, target)).toBeNull()
    vi.restoreAllMocks()
  })

  it('does not keep a Chirp fallback when Gemini should speak, nor long sentences', async () => {
    const set = vi.spyOn(kv, 'set').mockResolvedValue(undefined as never)
    const target = cacheTarget(req, {})
    await keepVoice(env, req, target, { ...audio, engine: 'chirp' })
    await keepVoice(env, { ...req, text: 'א'.repeat(CACHE_MAX_CHARS + 1) }, target, { ...audio, engine: 'gemini' })
    expect(set).not.toHaveBeenCalled()
    await keepVoice(env, req, cacheTarget(req, null), { ...audio, engine: 'chirp' })
    expect(set).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })

  it('a broken store never stops Shali from speaking', async () => {
    vi.spyOn(kv, 'get').mockRejectedValue(new Error('down'))
    expect(await readCachedVoice(env, req, 'x')).toBeNull()
    vi.restoreAllMocks()
  })
})

describe('Shali voice through Vertex EU', () => {
  it('is off without VERTEX_SA_KEY and on with a valid key', async () => {
    const { generateKeyPairSync } = await import('node:crypto')
    const { vertexConfig } = await import('./vertex.js')
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
    expect(vertexConfig({})).toBeNull()
    expect(vertexConfig({ VERTEX_SA_KEY: 'not json' })).toBeNull()
    const sa = JSON.stringify({ client_email: 'v@p.iam.gserviceaccount.com', private_key: privateKey, project_id: 'masha7000' })
    expect(vertexConfig({ VERTEX_SA_KEY: sa })).toMatchObject({ project: 'masha7000', clientEmail: 'v@p.iam.gserviceaccount.com' })
    expect(voiceEngine({ VERTEX_SA_KEY: sa })).toMatchObject({ geminiKey: '', vertex: { project: 'masha7000' } })
    expect(voiceEngine({ VERTEX_SA_KEY: sa, TTS_ENGINE: 'chirp' })).toBeNull()

    const calls: string[] = []
    const f = (async (url: string) => {
      calls.push(url)
      if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok' }))
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from('RIFF....WAVEdata').toString('base64') } }] } }] }))
    }) as unknown as typeof fetch
    const gem = voiceEngine({ VERTEX_SA_KEY: sa })!
    const r = await speakBest('k', { text: 'שלום', voice: 'Sadaltager', rate: 1, mode: 'lead' as const }, gem, f)
    expect(r.engine).toBe('gemini')
    expect(calls.some((u) => u.startsWith('https://aiplatform.eu.rep.googleapis.com/v1/projects/masha7000/locations/eu/'))).toBe(true)
    // Vertex failing with no AI Studio key falls through to Chirp.
    const down = (async (url: string) => (url.includes('oauth2') ? new Response(JSON.stringify({ access_token: 'tok' })) : url.includes('aiplatform') ? new Response('x', { status: 500 }) : new Response(JSON.stringify({ audioContent: Buffer.from('mp3').toString('base64') })))) as unknown as typeof fetch
    expect((await speakBest('k', { text: 'שלום', voice: 'Sadaltager', rate: 1, mode: 'lead' as const }, gem, down)).engine).toBe('chirp')
  })
})

describe('one voice per answer (owner, 2026-11-30: two voices in one answer)', () => {
  const sa = { project: 'p', clientEmail: 'v@p', privateKey: '' }
  const chirpMp3 = new Response(JSON.stringify({ audioContent: Buffer.from('mp3').toString('base64') }))
  const wav = JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from('RIFF....WAVEdata').toString('base64') } }] } }] })

  it('a later piece is not handed to Chirp for being slow; Vertex gets a second try', async () => {
    const vertexMod = await import('./vertex.js')
    let tries = 0
    const spy = vi.spyOn(vertexMod, 'vertexSpeak').mockImplementation(async () => {
      tries++
      if (tries === 1) throw new Error('vertex tts 429')
      return { bytes: Buffer.from('RIFF....WAVEdata'), engine: 'x' }
    })
    let t = 0
    const clock = () => (t += 1000)
    const f = (async () => chirpMp3.clone()) as unknown as typeof fetch
    const r = await speakBest('k', { text: 'שלום', voice: 'Charon', rate: 1, mode: 'patient' }, { geminiKey: '', vertex: sa }, f, clock)
    expect(r).toMatchObject({ engine: 'gemini', via: 'vertex' })
    expect(tries).toBe(2)
    // The first piece, which the manager waits for, does not retry: Chirp reads it.
    tries = 0
    const lead = await speakBest('k', { text: 'שלום', voice: 'Charon', rate: 1, mode: 'lead' }, { geminiKey: '', vertex: sa }, f, clock)
    expect(lead).toMatchObject({ engine: 'chirp', via: 'chirp' })
    expect(tries).toBe(1)
    spy.mockRestore()
  })

  it('gives a later piece 10 s, the first piece 4.5 s', async () => {
    const vertexMod = await import('./vertex.js')
    const budgets: number[] = []
    const spy = vi.spyOn(vertexMod, 'vertexSpeak').mockImplementation(async (_t, _v, _c, _w, _f, ms) => {
      budgets.push(ms ?? 0)
      return { bytes: Buffer.from('RIFF....WAVEdata'), engine: 'x' }
    })
    const f = (async () => new Response(wav)) as unknown as typeof fetch
    await speakBest('k', { text: 'א', voice: 'Charon', rate: 1, mode: 'lead' }, { geminiKey: '', vertex: sa }, f, () => 0)
    await speakBest('k', { text: 'א', voice: 'Charon', rate: 1, mode: 'patient' }, { geminiKey: '', vertex: sa }, f, () => 0)
    expect(budgets).toEqual([4500, 10_000])
    spy.mockRestore()
  })

  it('after a Chirp first piece, the rest of the answer is Chirp too, without asking Gemini', async () => {
    const seen: string[] = []
    const f = (async (url: string) => {
      seen.push(url)
      return chirpMp3.clone()
    }) as unknown as typeof fetch
    const r = await speakBest('k', { text: 'שלום', voice: 'Charon', rate: 1, mode: 'chirp' }, { geminiKey: 'g', vertex: sa }, f)
    expect(r.via).toBe('chirp')
    expect(seen).toEqual(['https://eu-texttospeech.googleapis.com/v1/text:synthesize'])
  })
})

describe('Shali voice through Vertex EU, keyless (Workload Identity Federation)', () => {
  const env = { VERTEX_WIF_AUDIENCE: '//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/p/providers/v', VERTEX_SA_EMAIL: 'shali-vertex@masha7000.iam.gserviceaccount.com', VERTEX_PROJECT: 'masha7000' }
  it('turns on from the three env vars and trades the Vercel token for a Google token', async () => {
    const { vertexConfig, vertexToken } = await import('./vertex.js')
    expect(vertexConfig({ VERTEX_WIF_AUDIENCE: env.VERTEX_WIF_AUDIENCE })).toBeNull()
    const cfg = vertexConfig(env)!
    expect(cfg).toMatchObject({ project: 'masha7000', serviceAccount: env.VERTEX_SA_EMAIL })
    const seen: { url: string; body: string; auth?: string }[] = []
    const f = (async (url: string, init: RequestInit) => {
      seen.push({ url, body: String(init.body), auth: (init.headers as Record<string, string>).Authorization })
      if (url.includes('sts.googleapis.com')) return new Response(JSON.stringify({ access_token: 'fed' }))
      return new Response(JSON.stringify({ accessToken: 'sa-token' }))
    }) as unknown as typeof fetch
    expect(await vertexToken(cfg, f, 1_000, () => 'vercel-jwt')).toBe('sa-token')
    expect(seen[0].body).toContain('vercel-jwt')
    expect(seen[1].url).toContain('serviceAccounts/shali-vertex%40masha7000.iam.gserviceaccount.com:generateAccessToken')
    expect(seen[1].auth).toBe('Bearer fed')
    // Cached: no second exchange.
    await vertexToken(cfg, f, 2_000, () => 'vercel-jwt')
    expect(seen).toHaveLength(2)
  })
  it('fails (so Shali falls back) when Vercel gives no token', async () => {
    const { vertexConfig, vertexToken } = await import('./vertex.js')
    await expect(vertexToken(vertexConfig({ ...env, VERTEX_SA_EMAIL: 'other@masha7000.iam.gserviceaccount.com' })!, fetch, 5_000, () => '')).rejects.toThrow('no Vercel OIDC token')
  })
})


describe('Shali voice through Vertex EU on Cloud Run (the service account of the service itself)', () => {
  it('takes the token from the metadata server, with no key and no federation', async () => {
    const { vertexConfig, vertexToken } = await import('./vertex.js')
    const cfg = vertexConfig({ K_SERVICE: 'masha7000', VERTEX_PROJECT: 'masha7000', VERTEX_WIF_AUDIENCE: 'ignored', VERTEX_SA_EMAIL: 'x' })!
    expect(cfg).toEqual({ project: 'masha7000', metadata: true })
    const seen: { url: string; flavor?: string }[] = []
    const f = (async (url: string, init: RequestInit) => {
      seen.push({ url, flavor: (init.headers as Record<string, string>)['Metadata-Flavor'] })
      return new Response(JSON.stringify({ access_token: 'run-token' }))
    }) as unknown as typeof fetch
    expect(await vertexToken(cfg, f, 10_000)).toBe('run-token')
    expect(seen).toEqual([{ url: 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', flavor: 'Google' }])
    expect(vertexConfig({ K_SERVICE: 'masha7000' })).toBeNull()
  })
})

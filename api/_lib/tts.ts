import type { Env } from './env.js'
import { kv } from './kv.js'
import { geminiSpeak, pcmToWav } from './gemini.js'
import { vertexConfig, vertexSpeak, type VertexConfig } from './vertex.js'
import { open, seal, sha256url } from './crypto.js'

// Shali's cloud voice (the owner's choice, 2026-11-13/14): Google Cloud Text-to-Speech, Chirp 3 HD
// Hebrew, a male voice. One sentence at a time comes in, MP3 goes back.
// Google has no monthly character limit for this service, and its Billing "spend caps" do not cover it
// (checked in the owner's console 2026-11-13), so the hard stop is this counter: characters per calendar
// month (UTC), refused from TTS_MONTHLY_CHARS on (default 900,000, under the 1,000,000 free a month).
// When refused, the phone speaks with its own voice, so Shali is never silent.
// The key (GOOGLE_TTS_API_KEY) is restricted in Google to this API only and lives only on the server.

/** Male then female voices (Gemini and Chirp 3 HD share the names), as in src/lib/cloudVoice.ts; the first is the default. */
export const CLOUD_VOICES = ['Sadaltager', 'Achird', 'Charon', 'Umbriel', 'Iapetus', 'Algieba', 'Kore', 'Leda', 'Aoede', 'Sulafat'] as const
export const MAX_TTS_CHARS = 600

export function ttsMonthlyLimit(e: NodeJS.ProcessEnv = process.env): number {
  const n = Number((e.TTS_MONTHLY_CHARS ?? '').trim())
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 900_000
}

const KEEP = 70 * 86_400
const charsKey = (now: Date) => `tts-chars:${now.toISOString().slice(0, 7)}`

/**
 * How long the manager can wait for this piece (owner, 2026-11-30: one answer in two voices). `lead`: the
 * first piece of an answer, which he waits for, so a slow Gemini is read by Chirp. `patient`: a later piece
 * or a phrase got ready ahead; it plays only after what comes before it, so Gemini gets its time and Chirp
 * reads it only if Gemini truly fails. `chirp`: the answer's first piece already came from Chirp, so the
 * rest is Chirp too: one voice per answer.
 */
export type TtsMode = 'lead' | 'patient' | 'chirp'
const MODES: readonly TtsMode[] = ['lead', 'patient', 'chirp']

export interface TtsRequest {
  text: string
  voice: (typeof CLOUD_VOICES)[number]
  rate: number
  mode: TtsMode
}

/** The body checked: text 1..600 chars, a known voice (else the default), rate 0.5..2 (else 1), mode (else lead). */
export function readTtsRequest(body: Record<string, unknown> | null): TtsRequest | null {
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text || text.length > MAX_TTS_CHARS) return null
  const voice = CLOUD_VOICES.find((v) => v === body?.voice) ?? CLOUD_VOICES[0]
  const r = Number(body?.rate)
  const rate = Number.isFinite(r) && r >= 0.5 && r <= 2 ? r : 1
  const mode = MODES.find((m) => m === body?.mode) ?? 'lead'
  return { text, voice, rate, mode }
}

/**
 * Counts the characters first (a failed call still counts: it may have been billed), then says whether
 * this month is still under the limit. Counting before calling means even a loop cannot pass the limit
 * by more than one sentence.
 */
export async function takeChars(env: Env, chars: number, now = new Date(), e: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const key = charsKey(now)
  const used = await kv.incrBy(env, key, chars, KEEP)
  return used <= ttsMonthlyLimit(e)
}

export async function readCharsUsed(env: Env, now = new Date()): Promise<number> {
  return Number((await kv.get(env, charsKey(now))) ?? 0)
}

/** Asks Google for the sentence as MP3. Throws with the status on any failure. */
export async function synthesize(apiKey: string, req: Pick<TtsRequest, 'text' | 'voice' | 'rate'>, fetchFn: typeof fetch = fetch): Promise<Uint8Array<ArrayBuffer>> {
  // Google's EU endpoint (israel-hosting stage 1, 2026-12-01): the text and audio stay in Europe. The same
  // key works there (checked 2026-12-01).
  const res = await fetchFn('https://eu-texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey },
    body: JSON.stringify({
      input: { text: req.text },
      voice: { languageCode: 'he-IL', name: `he-IL-Chirp3-HD-${req.voice}` },
      audioConfig: { audioEncoding: 'MP3', speakingRate: req.rate },
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`google tts ${res.status}`)
  const { audioContent } = (await res.json()) as { audioContent?: string }
  if (!audioContent) throw new Error('google tts empty')
  return new Uint8Array(Buffer.from(audioContent, 'base64'))
}

export const mp3 = (bytes: Uint8Array<ArrayBuffer>, type = 'audio/mpeg') =>
  new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' } })

// Since 2026-11-23 (the owner's pick by ear): with GEMINI_API_KEY set, Shali speaks with Gemini TTS
// (gemini.ts); TTS_ENGINE=chirp turns it back to Chirp alone. The plain text, no niqqud: with billing on,
// the owner heard plain Gemini as better than Gemini given Dicta's niqqud (2026-11-23), and it saves the
// Dicta round trip. Gemini takes ~2.5 s a sentence against Chirp's ~0.8 s, so it gets GEMINI_BUDGET_MS;
// anything slower or failing (429, outage) is read by Chirp in the same request, so Shali never waits
// long or goes silent.
const GEMINI_BUDGET_MS = 4500
// A piece nobody is waiting on yet (mode `patient`) gets this long, and Vertex a second try, before Chirp.
const PATIENT_BUDGET_MS = 10_000

// The voice is the one the manager picked with "קול: ענן N": all six names are Gemini voices too (owner,
// 2026-11-23: "where is Google's voice?" when ענן 1..6 all sounded the same).
// With VERTEX_SA_KEY set (vertex.ts, 2026-11-28) Gemini is asked at Google's EU endpoint first; on any failure
// the AI Studio key (if set) answers, then Chirp. `geminiKey` may then be '' (Vertex only).
export function voiceEngine(e: NodeJS.ProcessEnv = process.env): { geminiKey: string; vertex?: VertexConfig } | null {
  const key = (e.GEMINI_API_KEY ?? '').trim()
  const vertex = vertexConfig(e)
  if ((!key && !vertex) || (e.TTS_ENGINE ?? '').trim().toLowerCase() === 'chirp') return null
  return vertex ? { geminiKey: key, vertex } : { geminiKey: key }
}

/** Which service actually spoke: the phone logs it, so a fault log shows a voice switch. */
export type VoiceVia = 'vertex' | 'studio' | 'chirp'

/** One sentence as audio: Gemini when configured, else (or on any trouble) Chirp. */
export async function speakBest(
  apiKey: string,
  req: TtsRequest,
  gemini: { geminiKey: string; vertex?: VertexConfig } | null,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string; engine: 'gemini' | 'chirp'; via: VoiceVia }> {
  if (gemini && req.mode !== 'chirp') {
    const start = now()
    const patient = req.mode === 'patient'
    const budget = patient ? PATIENT_BUDGET_MS : GEMINI_BUDGET_MS
    const left = () => Math.max(1000, budget - (now() - start))
    try {
      if (gemini.vertex) {
        for (let attempt = 0; ; attempt++) {
          try {
            const { bytes } = await vertexSpeak(req.text, req.voice, gemini.vertex, pcmToWav, fetchFn, left())
            return { bytes: new Uint8Array(bytes), type: 'audio/wav', engine: 'gemini', via: 'vertex' }
          } catch (e) {
            console.error('vertex tts failed', (e as Error).message?.slice(0, 200))
            // A later piece has time: one more try (pieces are asked together, so Vertex may say 429 to one).
            if (patient && attempt === 0 && budget - (now() - start) > 2500) continue
            if (!gemini.geminiKey) throw e
            break
          }
        }
      }
      const { bytes } = await geminiSpeak(req.text, req.voice, gemini.geminiKey, fetchFn, left())
      return { bytes: new Uint8Array(bytes), type: 'audio/wav', engine: 'gemini', via: 'studio' }
    } catch (e) {
      console.error('gemini tts failed, Chirp instead', (e as Error).message?.slice(0, 200))
    }
  }
  return { bytes: await synthesize(apiKey, req, fetchFn), type: 'audio/mpeg', engine: 'chirp', via: 'chirp' }
}


// Pay for a sentence once (the owner, 2026-11-23; docs/GOAL.md "The voice costs too"): Shali says many
// sentences word for word ("רגע, בודק", "אשר או תקן", read-backs), so the audio of each short sentence is
// kept, sealed, for CACHE_DAYS after it was last said, and replayed: no Google call, no characters counted, and it plays at once.
// Only audio from the engine that should speak is kept (a Chirp fallback is not, so Gemini gets its turn
// next time), and the key holds the engine and voice, so changing either starts fresh. Short sentences
// only, which is what repeats and keeps each entry small (Gemini's WAV is ~48 KB a second).
export const CACHE_MAX_CHARS = 120
const CACHE_DAYS = 30
const CACHE_MAX_BYTES = 90_000

export function cacheTarget(req: TtsRequest, gemini: object | null): string {
  return gemini ? `gemini-styled|${req.voice}` : `chirp|${req.voice}|${req.rate}`
}

const cacheKey = async (env: Env, target: string, text: string) => `tts-cache:${await sha256url(`${env.sessionKey}|${target}|${text}`)}`

export async function readCachedVoice(env: Env, req: TtsRequest, target: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null> {
  if (req.text.length > CACHE_MAX_CHARS) return null
  try {
    const key = await cacheKey(env, target, req.text)
    const kept = await open<{ type: string; audio: string }>(env.sessionKey, await kv.get(env, key))
    // Each replay starts the 30 days again: a sentence Shali keeps saying stays; one not said for a month goes.
    if (kept) void kv.expire(env, key, CACHE_DAYS * 86_400).catch(() => undefined)
    return kept ? { bytes: new Uint8Array(Buffer.from(kept.audio, 'base64')), type: kept.type } : null
  } catch {
    return null
  }
}

export async function keepVoice(env: Env, req: TtsRequest, target: string, spoken: { bytes: Uint8Array; type: string; engine: string }): Promise<void> {
  if (req.text.length > CACHE_MAX_CHARS || spoken.bytes.length > CACHE_MAX_BYTES || !target.startsWith(spoken.engine)) return
  try {
    const value = await seal(env.sessionKey, { type: spoken.type, audio: Buffer.from(spoken.bytes).toString('base64') })
    await kv.set(env, await cacheKey(env, target, req.text), value, CACHE_DAYS * 86_400)
  } catch (e) {
    console.error('tts cache keep failed', (e as Error).message?.slice(0, 200))
  }
}

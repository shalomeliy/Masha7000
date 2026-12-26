import { assistantStream, pickModel, validConversation, type AssistantReply } from './_lib/assistant.js'
import { readBudget, recordSpend } from './_lib/budget.js'
import { readEnv, type Env } from './_lib/env.js'
import { clientIp, guarded, json, readJson, sameOrigin } from './_lib/http.js'
import { overLimit } from './_lib/rate.js'
import { canUseAssistant, canUseClaude, canUseCloudVoice, requireManager } from './_lib/session.js'
import { readSttRequest, sttKey, sttProvider, takeSeconds, transcribe, warmIsrael } from './_lib/stt.js'
import { cacheTarget, keepVoice, mp3, readCachedVoice, readTtsRequest, speakBest, takeChars, voiceEngine } from './_lib/tts.js'

// POST /api/assistant { messages, context }: one turn of the voice assistant, for the owner only,
// answered as JSON lines (an early spoken part, then the whole reply)
// (the user's rule: the budget is the owner's alone; a manager the owner opened Shali to in Settings
// uses only the free commands, and is told 'free-only'). The key stays here.
// POST /api/assistant?tts { text, voice, rate }: one sentence in Shali's cloud voice (Gemini as WAV,
// or Chirp as MP3; tts.ts speakBest), for
// the owner and the managers he opened Shali to (it costs nothing within Google's free monthly amount).
// POST /api/assistant?stt { audio }: a WAV recording as text, Google or OpenAI by STT_PROVIDER (stt.ts).
// GET /api/assistant: how much of this month's budget the assistant has used (budget.ts).

// Configured, not too many, signed in as the owner. (A same-site GET carries no Origin header,
// so only the POST, which spends money, also checks it.)
async function ownerGate(req: Request): Promise<{ env: Env } | { refuse: Response }> {
  const env = readEnv()
  if (!env) return { refuse: json({ reason: 'not-configured' }, 503) }
  if (req.method === 'POST' && !sameOrigin(req, env.appOrigin)) return { refuse: json({ reason: 'bad-origin' }, 403) }
  if (await overLimit(env, 'assistant', clientIp(req))) return { refuse: json({ reason: 'too-many' }, 429) }
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate
  const email = gate.session.email
  if (!(await canUseClaude(env, email, gate.team))) return { refuse: json({ reason: (await canUseAssistant(env, email, gate.team)) ? 'free-only' : 'not-owner' }, 403) }
  if (req.method === 'POST' && (await overLimit(env, 'assistantUser', email))) return { refuse: json({ reason: 'too-many' }, 429) }
  return { env }
}

export const GET = guarded(async (req: Request) => {
  const gate = await ownerGate(req)
  if ('refuse' in gate) return gate.refuse
  return json({ budget: await readBudget(gate.env) })
})

// The cloud voice: the same checks, its own rate bucket (a reply is several sentences), and any manager
// who may use Shali, also the free-only ones. Every refusal means "speak with the phone's voice".
async function speakSentence(req: Request): Promise<Response> {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (!sameOrigin(req, env.appOrigin)) return json({ reason: 'bad-origin' }, 403)
  if (await overLimit(env, 'tts', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  // A customer team: only once the owner turned Claude on for it (these spend the owner's monthly caps).
  if (!(await canUseCloudVoice(env, gate.session.email, gate.team))) return json({ reason: 'not-owner' }, 403)
  const apiKey = (process.env.GOOGLE_TTS_API_KEY ?? '').trim()
  if (!apiKey) return json({ reason: 'no-key' }, 503)
  if (await overLimit(env, 'ttsUser', gate.session.email)) return json({ reason: 'too-many' }, 429)
  const tts = readTtsRequest(await readJson(req, 4_000))
  if (!tts) return json({ reason: 'bad-body' }, 400)
  // An answer whose first piece came from Chirp asks the rest from Chirp too (tts.ts TtsMode).
  const engine = tts.mode === 'chirp' ? null : voiceEngine()
  const target = cacheTarget(tts, engine)
  // A sentence said before plays from the cache: free and at once (tts.ts).
  const kept = await readCachedVoice(env, tts, target)
  if (kept) {
    const res = mp3(kept.bytes, kept.type)
    res.headers.set('X-Voice-Engine', engine ? 'cache' : 'cache-chirp')
    return res
  }
  if (!(await takeChars(env, tts.text.length))) return json({ reason: 'over-budget' }, 402)
  try {
    const spoken = await speakBest(apiKey, tts, engine)
    await keepVoice(env, tts, target, spoken)
    const res = mp3(spoken.bytes, spoken.type)
    res.headers.set('X-Voice-Engine', spoken.via)
    return res
  } catch (e) {
    console.error('tts failed', (e as Error).message?.slice(0, 200))
    return json({ reason: 'tts-failed' }, 502)
  }
}

// POST /api/assistant?stt-warm: the phone says "about to listen"; wake the Israel service so the first words are not slow.
async function warmListening(req: Request): Promise<Response> {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (!sameOrigin(req, env.appOrigin)) return json({ reason: 'bad-origin' }, 403)
  if (await overLimit(env, 'stt-warm', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  const apiKey = sttKey('israel')
  if (sttProvider() !== 'israel' || !apiKey) return json({ warm: false })
  return json({ warm: await warmIsrael(apiKey) })
}

// Speech to text for the iPhone home-screen app (stt.ts): the same people as the cloud voice.
async function hearRecording(req: Request): Promise<Response> {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (!sameOrigin(req, env.appOrigin)) return json({ reason: 'bad-origin' }, 403)
  if (await overLimit(env, 'stt', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  // A customer team: only once the owner turned Claude on for it (these spend the owner's monthly caps).
  if (!(await canUseCloudVoice(env, gate.session.email, gate.team))) return json({ reason: 'not-owner' }, 403)
  const provider = sttProvider()
  const apiKey = sttKey(provider)
  if (!apiKey) return json({ reason: 'no-key', provider }, 503)
  if (await overLimit(env, 'sttUser', gate.session.email)) return json({ reason: 'too-many' }, 429)
  const stt = readSttRequest(await readJson(req, 1_400_000))
  if (!stt) return json({ reason: 'bad-body' }, 400)
  if (!(await takeSeconds(env, stt.seconds))) return json({ reason: 'over-budget' }, 402)
  const started = Date.now()
  try {
    try {
      const text = await transcribe(provider, apiKey, stt.wav, stt.lang)
      return json({ text, provider, ms: Date.now() - started })
    } catch (first) {
      // The Israel service is the only one with a fallback: Google answers when it is down or slow.
      const backup = sttKey('google')
      if (provider !== 'israel' || !backup) throw first
      console.error('israel stt failed, using google', (first as Error).message?.slice(0, 200))
      const text = await transcribe('google', backup, stt.wav, stt.lang)
      return json({ text, provider: 'google', ms: Date.now() - started })
    }
  } catch (e) {
    const detail = (e as Error).message?.slice(0, 200) ?? ''
    console.error('stt failed', detail)
    return json({ reason: 'stt-failed', provider, detail }, 502)
  }
}

export const POST = guarded(async (req: Request) => {
  if (new URL(req.url).searchParams.has('tts')) return speakSentence(req)
  if (new URL(req.url).searchParams.has('stt-warm')) return warmListening(req)
  if (new URL(req.url).searchParams.has('stt')) return hearRecording(req)
  const gate = await ownerGate(req)
  if ('refuse' in gate) return gate.refuse
  const { env } = gate
  const apiKey = (process.env.ANTHROPIC_API_KEY ?? '').trim()
  if (!apiKey) return json({ reason: 'no-key' }, 503)

  const body = await readJson(req, 400_000)
  if (!body) return json({ reason: 'bad-body' }, 400)
  if (!validConversation(body.messages) || !body.context || typeof body.context !== 'object') return json({ reason: 'bad-body' }, 400)
  // The month's cap is kept here too, not only by the Anthropic account's limit (code scan 2026-11-10):
  // once the counted spending reaches it, nothing is sent until the next month.
  const budget = await readBudget(env)
  if (budget.spentUsd >= budget.limitUsd) return json({ reason: 'over-budget', budget }, 402)
  // After each answer its cost is added to the month, and the new total goes back with it.
  const after = async (reply: AssistantReply) => {
    if (reply.ok) await recordSpend(env, pickModel(process.env.ASSISTANT_MODEL), reply.usage)
    return { budget: await readBudget(env) }
  }
  // Streamed: the spoken part goes out as soon as it is written (see assistantStream).
  return new Response(assistantStream(apiKey, body.messages, body.context, process.env.ASSISTANT_MODEL, false, after), {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  })
})

import { createSign } from 'node:crypto'

// Shali's voice through Google's EU endpoint on Vertex AI (owner's hosting decision, 2026-11-28: shifts and
// storage in Israel, AI processed in Europe; spikes/vertex-eu, plan docs/specs/israel-hosting-migration-PLAN.md
// stage 2). Signs in keyless (Vercel OIDC -> Workload Identity Federation -> service account, role Vertex AI User only:
// VERTEX_WIF_AUDIENCE + VERTEX_SA_EMAIL + VERTEX_PROJECT) or with a key (VERTEX_SA_KEY) and calls
// Gemini TTS at aiplatform.eu.rep.googleapis.com. Off unless one of them is set; any failure falls back to the
// AI Studio key / Chirp exactly as before.

export interface VertexConfig {
  project: string
  /** Key mode (a service-account JSON key). Org policy may forbid keys; then use the federation mode below. */
  clientEmail?: string
  privateKey?: string
  /** Federation mode (no key file): Vercel's OIDC token is exchanged for a short-lived Google token. */
  audience?: string
  serviceAccount?: string
  /** Cloud Run mode: the service's own service account, from Google's metadata server (no key, no federation). */
  metadata?: boolean
}

export function vertexConfig(e: NodeJS.ProcessEnv = process.env): VertexConfig | null {
  const project = (e.VERTEX_PROJECT ?? '').trim()
  const audience = (e.VERTEX_WIF_AUDIENCE ?? '').trim()
  const serviceAccount = (e.VERTEX_SA_EMAIL ?? '').trim()
  // On Cloud Run (stage 3) the service runs as its own service account: the simplest keyless way.
  if (e.K_SERVICE && project) return { project, metadata: true }
  if (audience && serviceAccount && project) return { project, audience, serviceAccount }
  const raw = (e.VERTEX_SA_KEY ?? '').trim()
  if (!raw) return null
  try {
    const j = JSON.parse(raw) as { client_email?: string; private_key?: string; project_id?: string }
    const p = project || (j.project_id ?? '').trim()
    if (!j.client_email || !j.private_key || !p) return null
    return { project: p, clientEmail: j.client_email, privateKey: j.private_key }
  } catch {
    return null
  }
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform'

let cached: { token: string; until: number; who: string } | null = null

/** Vercel hands each request its own OIDC token (header), also exposed in env for local runs. */
export function vercelOidcToken(e: NodeJS.ProcessEnv = process.env): string {
  const ctx = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as
    | { get?: () => { headers?: Record<string, string | undefined> } | undefined }
    | undefined
  const h = ctx?.get?.()?.headers?.['x-vercel-oidc-token']
  return (h || e.VERCEL_OIDC_TOKEN || '').trim()
}

async function federatedToken(cfg: VertexConfig, fetchFn: typeof fetch, oidc: string): Promise<string> {
  const sts = await fetchFn('https://sts.googleapis.com/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience: cfg.audience,
      scope: SCOPE,
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
      subjectToken: oidc,
    }),
    signal: AbortSignal.timeout(5000),
  })
  if (!sts.ok) throw new Error(`vertex sts ${sts.status}`)
  const { access_token: federated } = (await sts.json()) as { access_token?: string }
  if (!federated) throw new Error('vertex sts empty')
  const res = await fetchFn(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(cfg.serviceAccount ?? '')}:generateAccessToken`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${federated}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: [SCOPE], lifetime: '3600s' }),
      signal: AbortSignal.timeout(5000),
    },
  )
  if (!res.ok) throw new Error(`vertex impersonate ${res.status}`)
  const { accessToken } = (await res.json()) as { accessToken?: string }
  if (!accessToken) throw new Error('vertex impersonate empty')
  return accessToken
}

/** An OAuth access token for the service account (kept ~50 minutes in memory). */
export async function vertexToken(
  cfg: VertexConfig,
  fetchFn: typeof fetch = fetch,
  now = Date.now(),
  oidc: () => string = vercelOidcToken,
): Promise<string> {
  const who = cfg.metadata ? 'metadata' : cfg.audience ? `wif:${cfg.serviceAccount}` : (cfg.clientEmail ?? '')
  if (cached && cached.who === who && cached.until > now) return cached.token
  let token: string
  if (cfg.metadata) {
    const res = await fetchFn('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) throw new Error(`vertex metadata ${res.status}`)
    const { access_token } = (await res.json()) as { access_token?: string }
    if (!access_token) throw new Error('vertex metadata empty')
    token = access_token
  } else if (cfg.audience) {
    const t = oidc()
    if (!t) throw new Error('vertex: no Vercel OIDC token')
    token = await federatedToken(cfg, fetchFn, t)
  } else {
    const iat = Math.floor(now / 1000)
    const claim = { iss: cfg.clientEmail, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }
    const unsigned = `${b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64u(JSON.stringify(claim))}`
    const sig = createSign('RSA-SHA256').update(unsigned).sign(cfg.privateKey ?? '').toString('base64url')
    const res = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) throw new Error(`vertex token ${res.status}`)
    const { access_token } = (await res.json()) as { access_token?: string }
    if (!access_token) throw new Error('vertex token empty')
    token = access_token
  }
  cached = { token, until: now + 50 * 60_000, who }
  return token
}

const VERTEX_STYLE = 'calm, friendly, professional; casual everyday Israeli speech'
let styleRejected = false

const isWav = (b: Uint8Array) => b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF'

/** Gemini 3.8 Flash-Lite TTS on Vertex, EU multi-region. Returns WAV (PCM wrapped when the reply is bare). */
export async function vertexSpeak(
  text: string,
  voice: string,
  cfg: VertexConfig,
  wrapPcm: (pcm: Uint8Array) => Uint8Array,
  fetchFn: typeof fetch = fetch,
  ms = 15_000,
): Promise<{ bytes: Uint8Array; engine: string }> {
  const started = Date.now()
  const token = await vertexToken(cfg, fetchFn)
  const model = 'gemini-3.8-flash-lite-tts'
  const url = `https://aiplatform.eu.rep.googleapis.com/v1/projects/${encodeURIComponent(cfg.project)}/locations/eu/publishers/google/models/${model}:generateContent`
  // Same calm Israeli style as the AI Studio path, so every sentence keeps one character (owner, 2026-11-30: the
  // voice flipped between man and woman). If Vertex rejects the extra fields (400), ask once more without them.
  const ask = (styled: boolean) =>
    fetchFn(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-goog-user-project': cfg.project },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [styled ? { text, speech_metadata: { style: VERTEX_STYLE } } : { text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { ...(styled ? { languageCode: 'he-IL' } : {}), voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
      signal: AbortSignal.timeout(Math.max(1000, ms - (Date.now() - started))),
    })
  let res = styleRejected ? await ask(false) : await ask(true)
  if (res.status === 400 && !styleRejected) {
    styleRejected = true
    res = await ask(false)
  }
  if (!res.ok) throw new Error(`vertex tts ${res.status} ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`)
  const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[] }
  const b64 = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data
  if (!b64) throw new Error('vertex tts empty')
  const raw = new Uint8Array(Buffer.from(b64, 'base64'))
  return { bytes: isWav(raw) ? raw : wrapPcm(raw), engine: `${model} ${voice} (eu)` }
}

// Called by env.sh with the file Vercel wrote. Puts each setting where it belongs on Google Cloud:
// secrets into Secret Manager (Tel Aviv only), plain settings onto the Cloud Run service. Prints names only.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'

const P = 'masha7000'
const R = 'me-west1'
const RUN_SA = `masha7000-run@${P}.iam.gserviceaccount.com`

const SECRETS = ['GOOGLE_CLIENT_SECRET', 'SESSION_KEY', 'SESSION_KEY_PREVIOUS', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_TTS_API_KEY', 'OPENAI_API_KEY', 'RESEND_API_KEY', 'CLAUDE_LOG_TOKEN', 'ISRAEL_STT_TOKEN']
const NEEDED = ['GOOGLE_CLIENT_SECRET', 'SESSION_KEY']
const PLAIN = ['OWNER_EMAIL', 'VITE_GOOGLE_CLIENT_ID', 'ASSISTANT_BUDGET_USD', 'ASSISTANT_MODEL', 'FAULT_REPORT_EMAIL', 'FAULT_WHATSAPP', 'FEEDBACK_FROM', 'FEEDBACK_TO', 'STT_MONTHLY_SECONDS', 'STT_PROVIDER', 'TTS_ENGINE', 'TTS_MONTHLY_CHARS', 'ISRAEL_STT_URL']
// Not copied: Vercel's own, the Vertex sign-in of Vercel (Cloud Run signs in by itself), the Upstash store.
const SKIP = /^(VERCEL|VERTEX_|KV_|REDIS_|TURBO|NX_)|UPSTASH|_KV_|_REDIS_/

function parse(text) {
  const out = {}
  for (const line of text.split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (!m) continue
    let v = m[2]
    if (v.startsWith('"') && v.endsWith('"')) v = JSON.parse(v)
    out[m[1]] = v
  }
  return out
}

const gcloud = (args, input) =>
  execFileSync('gcloud', [...args, '--project', P, '--quiet'], { input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).toString()

function ask(name, hidden) {
  const where = WHERE[name] ? ` It is in: ${WHERE[name]}.` : ''
  process.stdout.write(`\n${name}: Vercel will not give it back.${where}\nPaste it and press Enter${hidden ? ' (it will not show)' : ''}, or just Enter to skip: `)
  const v = execFileSync('bash', ['-c', `read ${hidden ? '-s ' : ''}-r v </dev/tty; printf '%s' "$v"`], { stdio: ['inherit', 'pipe', 'inherit'] }).toString()
  process.stdout.write('\n')
  return v.trim()
}

function putSecret(name, value) {
  try {
    gcloud(['secrets', 'describe', name])
  } catch {
    gcloud(['secrets', 'create', name, '--replication-policy=user-managed', `--locations=${R}`])
  }
  gcloud(['secrets', 'versions', 'add', name, '--data-file=-'], value)
  gcloud(['secrets', 'add-iam-policy-binding', name, `--member=serviceAccount:${RUN_SA}`, '--role=roles/secretmanager.secretAccessor'])
}

// Vercel writes "[SENSITIVE]" for a value it will not give back: that is not a value.
const real = (v) => {
  const t = (v ?? '').trim()
  return t === '[SENSITIVE]' ? '' : t
}
const env = parse(readFileSync(process.argv[2], 'utf8'))
// A second source: the owner's own .env.local uploaded to Cloud Shell as ~/masha-secrets.env (deleted at the end).
const extraFile = `${homedir()}/masha-secrets.env`
const extra = existsSync(extraFile) ? parse(readFileSync(extraFile, 'utf8')) : {}
// The Israel speech service already holds its own token.
try {
  const svc = JSON.parse(execFileSync('gcloud', ['run', 'services', 'describe', 'zipformer-il', '--region', R, '--project', P, '--format=json'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())
  const tok = (svc.spec?.template?.spec?.containers?.[0]?.env ?? []).find((e) => e.name === 'STT_TOKEN')?.value
  if (tok && !extra.ISRAEL_STT_TOKEN) extra.ISRAEL_STT_TOKEN = tok
} catch {}
const value = (name) => real(env[name]) || real(extra[name])
const WHERE = {
  GOOGLE_CLIENT_SECRET: 'Google Cloud > APIs & Services > Credentials > the OAuth client',
  SESSION_KEY: 'only where you saved it (it is in your .env.local if that is the same one)',
  ANTHROPIC_API_KEY: 'console.anthropic.com > API keys (a new key is fine)',
  GEMINI_API_KEY: 'aistudio.google.com > API keys',
  GOOGLE_TTS_API_KEY: 'Google Cloud > APIs & Services > Credentials > API keys',
  RESEND_API_KEY: 'resend.com > API keys (a new key is fine)',
  CLAUDE_LOG_TOKEN: 'your .env.local',
  UPSTASH_URL: 'console.upstash.com > the database > REST API > UPSTASH_REDIS_REST_URL',
  UPSTASH_TOKEN: 'console.upstash.com > the database > REST API > UPSTASH_REDIS_REST_TOKEN',
}
const bySuffix = (...s) => Object.entries(env).find(([k, v]) => real(v) && s.some((x) => k === x || k.endsWith(`_${x}`)))?.[1] ?? ''

// 1. Secrets
const mounted = []
const dropSecrets = []
const dropPlain = []
for (const name of SECRETS) {
  let v = value(name)
  if (!v && (name in env || NEEDED.includes(name))) v = ask(name, true)
  if (!v) {
    dropSecrets.push(name) // a "[SENSITIVE]" left from an earlier run must not stay on the service
    continue
  }
  putSecret(name, v)
  mounted.push(`${name}=${name}:latest`)
  console.log(`secret: ${name}`)
}
// The Upstash keys, only for the one-time copy (migrate.sh). The server itself never gets them.
const up = { UPSTASH_URL: real(bySuffix('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL')), UPSTASH_TOKEN: real(bySuffix('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN')) }
for (const [name, found] of Object.entries(up)) {
  const v = found || real(extra[name]) || ask(name, name === 'UPSTASH_TOKEN')
  if (!v) {
    console.log(`MISSING: ${name} (the copy from Upstash needs it)`)
    continue
  }
  putSecret(name, v)
  console.log(`secret (for the copy only): ${name}`)
}

// 2. Plain settings, plus the address of the service itself
const url = gcloud(['run', 'services', 'describe', 'masha7000', '--region', R, '--format=value(status.url)']).trim()
const plain = { APP_ORIGIN: url }
for (const name of PLAIN) {
  let v = value(name)
  if (!v && name in env) v = ask(name, false)
  if (v) plain[name] = v
  else dropPlain.push(name)
}
const pairs = Object.entries(plain).map(([k, v]) => `${k}=${v}`)
if (pairs.some((p) => p.includes('@@'))) throw new Error('a value contains "@@"')
gcloud(['run', 'services', 'update', 'masha7000', '--region', R, `--update-env-vars=^@@^${pairs.join('@@')}`, ...(mounted.length ? [`--update-secrets=${mounted.join(',')}`] : []), ...(dropSecrets.length ? [`--remove-secrets=${dropSecrets.join(',')}`] : []), ...(dropPlain.length ? [`--remove-env-vars=${dropPlain.join(',')}`] : [])])
if (dropSecrets.length) console.log(`left out (not set): ${dropSecrets.join(', ')}`)
console.log(`settings: ${Object.keys(plain).join(', ')}`)

if (existsSync(extraFile)) execFileSync('shred', ['-u', extraFile])
const left = Object.keys(env).filter((k) => !SECRETS.includes(k) && !PLAIN.includes(k) && !SKIP.test(k))
if (left.length) console.log(`not copied (tell Claude if one is needed): ${left.join(', ')}`)
console.log(`\nENV DONE. The app in Tel Aviv: ${url}`)

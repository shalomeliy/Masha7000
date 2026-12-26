import { createClient } from 'redis'
import type { Env } from './env.js'
import { firestoreKv, type FirestoreKv } from './kvFirestore.js'

// The server's small store: Upstash over its REST API, a plain Redis connection (REDIS_URL,
// Vercel Marketplace "Redis"), or Firestore in Tel Aviv (KV_BACKEND=firestore, Cloud Run; kvFirestore.ts). Holds only: the owner's sealed refresh token, a sealed cached
// access token, the allowed emails, the workers' details form and its sealed answers, the weekly constraints form and its sealed answers, the sealed
// sign-in sessions, each person's sealed two-step secret, short-lived rate-limit counters, the
// voice assistant's spending this month (budget.ts), the sealed log of what went to Claude (claudeLog.ts), the sealed security log (audit.ts), and the
// sealed audio of Shali's short sentences for 30 days, so a repeated one is not paid for again (tts.ts).

export const KEYS = {
  refresh: 'owner:refresh',
  access: 'owner:access',
  allowed: 'allowed',
  /** Allowed managers the owner marked as regular (not admin): no access list, API keys, backup or security settings. Not in this set = admin, so every manager from before roles stays an admin. */
  regular: 'regular',
  /** Allowed managers the owner also opened the voice assistant to (it spends the owner's monthly budget). */
  assistant: 'assistant',
  /** Of those, the ones whose Shali may also ask Claude (the owner's budget; the owner's choice per manager, 2026-11-23). */
  assistantClaude: 'assistant-claude',
  joinForm: 'join:form',
  joinSubs: 'join:subs',
  joinSent: 'join:sent',
  /** The weekly constraints form (sealed), the workers' sealed answers, and "<week>|<workerId>" of who answered. */
  consForm: 'cons:form',
  consSubs: 'cons:subs',
  consAnswered: 'cons:answered',
  /** The workers' calendar link (api/_lib/routes/calendar.ts): the sealed { code, epoch } record. */
  calForm: 'cal:form',
  /** When a worker first answered a week (ms), for the two-hour window to fix it. */
  consFirst: (week: string, workerId: string) => `cons:first:${week}:${workerId}`,
  /** The phone (a random id it keeps) that first answered a week for a worker: another phone's answer waits for the manager. */
  consDevice: (week: string, workerId: string) => `cons:device:${week}:${workerId}`,
  /** A worker's last answer, sealed, behind the token their phone keeps: the form opens with it. */
  consEdit: (token: string) => `cons:edit:${token}`,
  /** The worker portal (api/_lib/routes/worker.ts): the one device that holds a worker's name (sealed), the pending second device (sealed),
   *  the workers with a device or a waiting request, when they last came, and which shifts they pressed "ראיתי" on (with what they looked like). */
  wDev: (workerId: string) => `w:dev:${workerId}`,
  wPend: (workerId: string) => `w:pend:${workerId}`,
  wConn: 'w:conn',
  wLast: (workerId: string) => `w:last:${workerId}`,
  wSeen: (workerId: string) => `w:seen:${workerId}`,
  /** sess:<sid> = one signed-in device; sessions:<email> = that person's sids. */
  session: (sid: string) => `sess:${sid}`,
  sessionsOf: (email: string) => `sessions:${email}`,
  /** mfa:<email> = the person's two-step secret; mfa-setup:<email> = one being set up (15 minutes). */
  mfa: (email: string) => `mfa:${email}`,
  mfaSetup: (email: string) => `mfa-setup:${email}`,
  rate: (bucket: string, id: string) => `rl:${bucket}:${id}`,
  /** The sealed "what went to Claude" log (claudeLog.ts). */
  claudeLog: 'claude-log',
  /** The sealed list of Settings requests (settingsRequests.ts). */
  settingsReqs: 'settings-requests',
  /** Outside API keys (api/_lib/apiKeys.ts): apikey:<sha256 of the key> = the sealed key record; apikeys = those hashes. */
  apiKey: (hash: string) => `apikey:${hash}`,
  apiKeys: 'apikeys',
  apiKeyUsed: (id: string) => `apikey-used:${id}`,
  /** The last outside API calls, newest first (no bodies). */
  apiLog: 'api-log',
  /** The sealed security log (audit.ts), newest first. */
  audit: 'audit-log',
  /** A code already used: a 30-second step, or a backup code's hash. */
  mfaUsed: (email: string, what: string) => `mfa-used:${email}:${what}`,
} as const

type Arg = string | number

async function rest<T>(env: Env, args: Arg[]): Promise<T> {
  const res = await fetch(env.kvUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.kvToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args.map(String)),
  })
  if (!res.ok) throw new Error(`KV ${res.status}`)
  return ((await res.json()) as { result: T }).result
}

// One connection per warm function instance, opened on first use.
// RESP: 2 keeps the wire protocol redis 5 used (redis 6 made RESP3 the default).
async function open(url: string) {
  const client = createClient({ url, RESP: 2 })
  client.on('error', () => {}) // a dropped connection reconnects; a failed command still throws
  await client.connect()
  return client
}
let tcp: ReturnType<typeof open> | null = null
function connection(url: string) {
  tcp ??= open(url).catch((e) => {
    tcp = null
    throw e
  })
  return tcp
}

async function command<T>(env: Env, ...args: Arg[]): Promise<T> {
  if (env.kvToken !== 'tcp') return rest<T>(env, args)
  const client = await connection(env.kvUrl)
  return (await client.sendCommand(args.map(String))) as T
}

const fsStores = new Map<string, FirestoreKv>()
/** The Firestore store when this server runs on it (env.kvToken 'firestore', env.kvUrl = database id), else null. */
function fsOf(env: Env): FirestoreKv | null {
  if (env.kvToken !== 'firestore') return null
  let s = fsStores.get(env.kvUrl)
  if (!s) fsStores.set(env.kvUrl, (s = firestoreKv(env.kvUrl)))
  return s
}

async function redisIncrBy(env: Env, key: string, by: number, exSeconds?: number) {
  const n = Number(by === 1 ? await command<number>(env, 'INCR', key) : await command<number>(env, 'INCRBY', key, Math.round(by)))
  if (exSeconds && n === Math.round(by)) await command(env, 'EXPIRE', key, exSeconds)
  return n
}

export const kv = {
  get: (env: Env, key: string) => fsOf(env)?.get(key) ?? command<string | null>(env, 'GET', key),
  set: (env: Env, key: string, value: string, exSeconds?: number) =>
    fsOf(env)?.set(key, value, exSeconds) ??
    (exSeconds ? command(env, 'SET', key, value, 'EX', exSeconds) : command(env, 'SET', key, value)),
  del: (env: Env, ...keys: string[]) => fsOf(env)?.del(...keys) ?? command(env, 'DEL', ...keys),
  members: (env: Env, key: string) => fsOf(env)?.members(key) ?? command<string[]>(env, 'SMEMBERS', key),
  isMember: async (env: Env, key: string, value: string) =>
    fsOf(env)?.isMember(key, value) ?? Number(await command<number>(env, 'SISMEMBER', key, value)) === 1,
  add: (env: Env, key: string, value: string) => fsOf(env)?.add(key, value) ?? command(env, 'SADD', key, value),
  remove: (env: Env, key: string, value: string) => fsOf(env)?.remove(key, value) ?? command(env, 'SREM', key, value),
  /** Sets the key only if it is not there yet; true when this call got it (atomic, for one-time use). */
  claim: async (env: Env, key: string, exSeconds: number) =>
    fsOf(env)?.claim(key, exSeconds) ?? (await command<string | null>(env, 'SET', key, '1', 'NX', 'EX', exSeconds)) === 'OK',
  /** Adds 1. With `exSeconds`, the key expires that long after it was made (every counter has its window in the key). */
  incr: (env: Env, key: string, exSeconds?: number) => fsOf(env)?.incrBy(key, 1, exSeconds) ?? redisIncrBy(env, key, 1, exSeconds),
  incrBy: (env: Env, key: string, by: number, exSeconds?: number) =>
    fsOf(env)?.incrBy(key, by, exSeconds) ?? redisIncrBy(env, key, by, exSeconds),
  /** Sets the key only if it is not there yet (keeps the first value). */
  setNew: (env: Env, key: string, value: string, exSeconds: number) =>
    fsOf(env)?.setNew(key, value, exSeconds) ?? command(env, 'SET', key, value, 'NX', 'EX', exSeconds),
  expire: (env: Env, key: string, seconds: number) => fsOf(env)?.expire(key, seconds) ?? command(env, 'EXPIRE', key, seconds),
  /** Adds at the head of a list and keeps only its first `keep` items (newest first). */
  pushKeep: async (env: Env, key: string, value: string, keep: number) => {
    const f = fsOf(env)
    if (f) return f.pushKeep(key, value, keep)
    await command(env, 'LPUSH', key, value)
    await command(env, 'LTRIM', key, 0, keep - 1)
  },
  list: (env: Env, key: string, count: number) => fsOf(env)?.list(key, count) ?? command<string[]>(env, 'LRANGE', key, 0, count - 1),
}

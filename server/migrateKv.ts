import { createClient } from 'redis'
import { openWith } from '../api/_lib/crypto.js'
import { KEYS } from '../api/_lib/kv.js'
import { firestoreKv } from '../api/_lib/kvFirestore.js'

// One-time copy of the server's small store from Upstash to Firestore in Tel Aviv (stage 3, step 9).
// Runs as a Cloud Run Job from the app's own image (deploy/cloudrun/migrate.sh), so the Upstash keys come
// from Secret Manager and never pass through a chat or a screen. Only READS Upstash.
//   --dry-run   counts keys by kind and by prefix, prints no value, writes nothing
//   (no flag)   copies; each key is mirrored (a set or list is cleared on the Firestore side first),
//               so running it again before the switch (stage 4) brings over only the newest state.
// Not copied: sign-in sessions (everyone signs in again once, as planned), rate-limit counters, 2FA setups
// that were in progress (15 minutes).

const SKIP = [/^sess:/, /^sessions:/, /^rl:/, /^mfa-setup:/, /^t:[^:]+:rl:/]
const INTEGER = /^(0|-?[1-9]\d{0,14})$/

type Upstash = <T>(...args: (string | number)[]) => Promise<T>

export function upstash(url: string, token: string, fetchFn: typeof fetch = fetch): Upstash {
  return async <T>(...args: (string | number)[]) => {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args.map(String)),
    })
    if (!res.ok) throw new Error(`upstash ${res.status}`)
    return ((await res.json()) as { result: T }).result
  }
}

/** What an address looks like with every letter and digit hidden (runs become one "x"), so a broken one can be
 *  fixed from a screenshot without showing its password: "redis://x:x@x-x.x.x:x". */
export const urlShape = (url: string) =>
  url
    .slice(0, 300)
    .replace(/[A-Za-z0-9]+/g, 'x')
    .replace(/\s/g, '␣')

/** The live store over a plain Redis connection (Vercel's Redis, `REDIS_URL`): the same commands, read only. */
export async function redisSource(url: string): Promise<{ src: Upstash; close: () => Promise<void> }> {
  try {
    new URL(url)
  } catch {
    throw new Error(`SOURCE_REDIS_URL is not an address. Its shape: ${urlShape(url)}`)
  }
  const client = createClient({ url, RESP: 2 })
  client.on('error', () => {})
  await client.connect()
  const src = (async (...args: (string | number)[]) => client.sendCommand(args.map(String))) as Upstash
  return { src, close: async () => void (await client.quit()) }
}

/** A short label for counting, with no ids or emails in it. */
export const prefixOf = (key: string) => {
  const parts = key.split(':')
  if (parts[0] === 't') return `t:*:${parts[2] ?? ''}`
  return parts[0]
}

export interface Target {
  set(key: string, value: string, exSeconds?: number): Promise<void>
  incrBy(key: string, by: number, exSeconds?: number): Promise<number>
  add(key: string, value: string): Promise<void>
  pushKeep(key: string, value: string, keep: number): Promise<void>
  del(...keys: string[]): Promise<void>
}

export async function migrate(src: Upstash, dst: Target | null, log: (line: string) => void = console.log) {
  const counts: Record<string, number> = {}
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1)
  let cursor = '0'
  do {
    const [next, keys] = await src<[string, string[]]>('SCAN', cursor, 'COUNT', 500)
    cursor = next
    for (const key of keys) {
      if (SKIP.some((re) => re.test(key))) {
        bump('skipped')
        continue
      }
      const type = await src<string>('TYPE', key)
      bump(`${type} ${prefixOf(key)}`)
      if (!dst) continue
      if (type === 'string') {
        const [value, pttl] = await Promise.all([src<string | null>('GET', key), src<number>('PTTL', key)])
        if (value === null || pttl === -2) continue
        const ex = pttl > 0 ? Math.ceil(pttl / 1000) : undefined
        await dst.del(key)
        // Numbers stay numbers, so a counter keeps adding up on Firestore (get() still reads "123").
        if (INTEGER.test(value)) await dst.incrBy(key, Number(value), ex)
        else await dst.set(key, value, ex)
      } else if (type === 'set') {
        const members = await src<string[]>('SMEMBERS', key)
        await dst.del(key)
        for (const m of members) await dst.add(key, m)
      } else if (type === 'list') {
        const items = await src<string[]>('LRANGE', key, 0, -1)
        await dst.del(key)
        // Oldest first, so the newest ends up first, as in Redis.
        for (const v of [...items].reverse()) await dst.pushKeep(key, v, Math.max(items.length, 1))
      } else {
        bump(`unknown-type ${type}`)
      }
    }
  } while (cursor !== '0')
  for (const [k, n] of Object.entries(counts).sort()) log(`${k}: ${n}`)
  log(dst ? 'COPIED' : 'DRY RUN (nothing written)')
  return counts
}

async function main() {
  const redisUrl = (process.env.SOURCE_REDIS_URL ?? '').trim()
  const url = (process.env.UPSTASH_URL ?? '').trim()
  const token = (process.env.UPSTASH_TOKEN ?? '').trim()
  if (!redisUrl && !(url && token)) throw new Error('SOURCE_REDIS_URL, or UPSTASH_URL and UPSTASH_TOKEN, are needed (from Secret Manager)')
  const tcp = redisUrl ? await redisSource(redisUrl) : null
  const dry = process.argv.includes('--dry-run')
  // The copied data is sealed with SESSION_KEY: the Cloud Run copy is useless unless it has the same key.
  const key = (process.env.SESSION_KEY ?? '').trim()
  const src = tcp?.src ?? upstash(url, token)
  const sample = await src<string | null>('GET', KEYS.refresh)
  const matches = !!key && !!sample && (await openWith(key, sample)) !== null
  console.log(`SESSION_KEY matches the live data: ${matches ? 'yes' : 'NO'}`)
  if (!matches && !dry) throw new Error('not copying: SESSION_KEY on Cloud Run is not the one the live data was sealed with')
  try {
    await migrate(src, dry ? null : firestoreKv((process.env.FIRESTORE_DB ?? '').trim() || '(default)'))
  } finally {
    await tcp?.close()
  }
}

if (process.argv[1]?.endsWith('migrateKv.js')) {
  main().then(() => process.exit(0), (e) => {
    console.error('FAILED', (e as Error).message)
    process.exit(1)
  })
}

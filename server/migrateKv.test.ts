import { describe, expect, it } from 'vitest'
import { migrate, prefixOf, type Target } from './migrateKv.js'

// A fake Upstash holding one of each kind, and a target that records what was written.
function source() {
  const data: Record<string, { type: string; value: unknown; pttl?: number }> = {
    allowed: { type: 'set', value: ['a@x.com', 'b@x.com'] },
    'mfa:a@x.com': { type: 'string', value: 'sealed-secret' },
    'sess:abc': { type: 'string', value: 'sealed-session' },
    'sessions:a@x.com': { type: 'set', value: ['abc'] },
    'rl:signIn:1.2.3.4:99': { type: 'string', value: '3', pttl: 5000 },
    't:tm_1:rl:x': { type: 'string', value: '1' },
    'audit-log': { type: 'list', value: ['newest', 'middle', 'oldest'] },
    'tts-chars:2026-11': { type: 'string', value: '12345', pttl: 3_000_500 },
    'cons:form': { type: 'string', value: '007-not-a-number' },
    'mfa-setup:a@x.com': { type: 'string', value: 'x' },
  }
  const keys = Object.keys(data)
  const calls: string[] = []
  const src = async <T,>(...args: (string | number)[]): Promise<T> => {
    const [cmd, key] = args.map(String)
    calls.push(cmd)
    if (cmd === 'SCAN') return (key === '0' ? ['7', keys.slice(0, 5)] : ['0', keys.slice(5)]) as T
    const d = data[key]
    if (cmd === 'TYPE') return d.type as T
    if (cmd === 'GET') return d.value as T
    if (cmd === 'PTTL') return (d.pttl ?? -1) as T
    if (cmd === 'SMEMBERS' || cmd === 'LRANGE') return d.value as T
    throw new Error(`unexpected ${cmd}`)
  }
  return { src, calls }
}

function target() {
  const wrote: string[] = []
  const t: Target = {
    set: async (k, v, ex) => void wrote.push(`set ${k}=${v} ex=${ex ?? '-'}`),
    incrBy: async (k, by, ex) => (wrote.push(`num ${k}=${by} ex=${ex ?? '-'}`), by),
    add: async (k, v) => void wrote.push(`add ${k} ${v}`),
    pushKeep: async (k, v, keep) => void wrote.push(`push ${k} ${v} keep=${keep}`),
    del: async (...k) => void wrote.push(`del ${k.join(',')}`),
  }
  return { t, wrote }
}

describe('Upstash to Firestore copy', () => {
  it('a dry run only reads, counts by kind and prefix, and prints no value', async () => {
    const { src, calls } = source()
    const lines: string[] = []
    await migrate(src, null, (l) => lines.push(l))
    expect(calls.every((c) => ['SCAN', 'TYPE'].includes(c))).toBe(true)
    expect(lines.join('\n')).not.toMatch(/sealed|a@x\.com|1\.2\.3\.4|tm_1/)
    expect(lines).toContain('skipped: 5')
    expect(lines).toContain('set allowed: 1')
    expect(lines.at(-1)).toBe('DRY RUN (nothing written)')
  })

  it('copies strings, numbers, sets and lists; skips sessions, rate limits and 2FA setups', async () => {
    const { src } = source()
    const { t, wrote } = target()
    await migrate(src, t, () => {})
    expect(wrote).toContain('set mfa:a@x.com=sealed-secret ex=-')
    expect(wrote).toContain('num tts-chars:2026-11=12345 ex=3001')
    expect(wrote).toContain('set cons:form=007-not-a-number ex=-')
    expect(wrote.filter((w) => w.startsWith('add allowed'))).toEqual(['add allowed a@x.com', 'add allowed b@x.com'])
    // Mirrored: cleared first, then oldest first so the newest ends first.
    const log = wrote.filter((w) => w.includes('audit-log'))
    expect(log).toEqual(['del audit-log', 'push audit-log oldest keep=3', 'push audit-log middle keep=3', 'push audit-log newest keep=3'])
    expect(wrote.join('\n')).not.toMatch(/sess|rl:|mfa-setup/)
  })

  it('labels keys without ids or emails', () => {
    expect(prefixOf('mfa:a@x.com')).toBe('mfa')
    expect(prefixOf('t:tm_123:cons:subs')).toBe('t:*:cons')
  })
})

describe('address shape', () => {
  it('hides every letter and digit', async () => {
    const { urlShape } = await import('./migrateKv.js')
    expect(urlShape('redis://default:s3cr3t@redis-1.c2.eu-west-1.cloud.com:12345')).toBe('x://x:x@x-x.x.x-x-x.x.x:x')
    expect(urlShape('"redis://a b"')).toBe('"x://x␣x"')
  })
})

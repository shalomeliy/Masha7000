// Spike server: GET /run (Cloud Run lets in only the owner's Google sign-in, no public access) runs every check against the real Firestore
// database (FIRESTORE_DB) and answers with a JSON report. Uses only keys under "spike:".
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { makeKv } from './kv.mjs'

const kv = makeKv(process.env.FIRESTORE_DB || 'kv-spike')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function timed(n, fn) {
  const ms = []
  for (let i = 0; i < n; i++) {
    const t = performance.now()
    await fn(i)
    ms.push(performance.now() - t)
  }
  ms.sort((a, b) => a - b)
  const p = (q) => Math.round(ms[Math.min(ms.length - 1, Math.floor(q * ms.length))])
  return { p50: p(0.5), p95: p(0.95), max: Math.round(ms.at(-1)) }
}

async function run() {
  const r = { checks: {}, ms: {} }
  const ok = (name, cond, detail) => (r.checks[name] = cond ? 'ok' : `FAIL ${JSON.stringify(detail)}`)
  const k = `spike:${Date.now()}:`

  // 1. Plain get / set / expiry / del
  await kv.set(k + 's', 'hello')
  ok('get-set', (await kv.get(k + 's')) === 'hello')
  await kv.set(k + 'e', 'soon', 2)
  ok('expiry-before', (await kv.get(k + 'e')) === 'soon')
  await sleep(2200)
  ok('expiry-after', (await kv.get(k + 'e')) === null)
  await kv.del(k + 's')
  ok('del', (await kv.get(k + 's')) === null)

  // 2. Sets
  await kv.add(k + 'set', 'a@x.com')
  await kv.add(k + 'set', 'b@x.com')
  await kv.add(k + 'set', 'a@x.com')
  const m = (await kv.members(k + 'set')).sort()
  ok('set-members', m.join() === 'a@x.com,b@x.com', m)
  ok('set-isMember', (await kv.isMember(k + 'set', 'b@x.com')) && !(await kv.isMember(k + 'set', 'c@x.com')))
  await kv.remove(k + 'set', 'a@x.com')
  ok('set-remove', (await kv.members(k + 'set')).join() === 'b@x.com')

  // 3. One-time use under a race: 20 at once, exactly one wins (2FA code reuse)
  const wins = await Promise.all(Array.from({ length: 20 }, () => kv.claim(k + 'claim', 120)))
  ok('claim-race-one-winner', wins.filter(Boolean).length === 1, wins.filter(Boolean).length)
  ok('claim-again-false', (await kv.claim(k + 'claim', 120)) === false)
  await kv.claim(k + 'claim2', 1)
  await sleep(1200)
  ok('claim-after-expiry', (await kv.claim(k + 'claim2', 60)) === true)
  ok('setNew-keeps-first', (await kv.setNew(k + 'first', 'A', 60)) === 'OK' && (await kv.setNew(k + 'first', 'B', 60)) === null && (await kv.get(k + 'first')) === 'A')

  // 4. Counters under a race: 30 at once = 30 (rate limits, monthly budget)
  await Promise.all(Array.from({ length: 30 }, () => kv.incr(k + 'n', 60)))
  const n = await kv.get(k + 'n')
  ok('incr-race-30', n === '30', n)
  ok('incrBy', (await kv.incrBy(k + 'n', 12.4)) === 42)
  // rate.ts: the window is in the key; a counter is over the limit once it passes max
  const win = k + 'rl:' + Math.floor(Date.now() / 60_000)
  const seen = await Promise.all(Array.from({ length: 12 }, () => kv.incr(win, 120)))
  ok('rate-limit-reached', Math.max(...seen) === 12 && seen.filter((x) => x > 10).length >= 1, seen)

  // 5. Lists: newest first, trimmed (security log keeps 1000 sealed entries of ~600 bytes)
  for (let i = 0; i < 25; i++) await kv.pushKeep(k + 'list', `item${i}`, 20)
  const l = await kv.list(k + 'list', 50)
  ok('list-newest-first', l[0] === 'item24' && l[1] === 'item23', l.slice(0, 3))
  ok('list-trimmed', l.length <= 22 && l.length >= 20, l.length)
  const big = randomBytes(450).toString('base64') // ~600 chars, like a sealed audit entry
  const t0 = performance.now()
  await Promise.all(Array.from({ length: 10 }, (_, i) => Promise.all(Array.from({ length: 110 }, (_, j) => kv.set(`${k}bulk:${i}:${j}`, big)))))
  r.ms.write1100 = Math.round(performance.now() - t0)

  // 6. Audio cache entry: up to 90 KB in one value
  const audio = randomBytes(67_000).toString('base64')
  await kv.set(k + 'audio', audio, 60)
  ok('audio-90kb', (await kv.get(k + 'audio')) === audio)

  // 7. Speed, from inside Tel Aviv (one request = one call; the app does 2-6 per screen)
  r.ms.get = await timed(30, () => kv.get(k + 'first'))
  r.ms.getMissing = await timed(30, () => kv.get(k + 'nothing'))
  r.ms.set = await timed(30, (i) => kv.set(k + 'w' + i, 'v', 60))
  r.ms.isMember = await timed(30, () => kv.isMember(k + 'set', 'b@x.com'))
  r.ms.claim = await timed(30, (i) => kv.claim(k + 'c' + i, 60))
  r.ms.incr = await timed(30, () => kv.incr(k + 'speed', 60))
  r.ms.pushKeep = await timed(15, (i) => kv.pushKeep(k + 'plist', 'x' + i, 1000))
  r.ms.list50 = await timed(10, () => kv.list(k + 'plist', 50))

  // clean up what this run wrote (bulk keys stay until cleanup.sh deletes the database)
  await kv.del(k + 'set', k + 'claim', k + 'claim2', k + 'first', k + 'n', k + 'list', k + 'audio', k + 'speed', k + 'plist', k + 'e', win)
  r.passed = Object.values(r.checks).every((v) => v === 'ok')
  return r
}

createServer(async (req, res) => {
  if (!req.url.startsWith('/run')) return res.writeHead(404).end('no')
  const t = performance.now()
  try {
    const r = await run()
    r.totalMs = Math.round(performance.now() - t)
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r, null, 1))
  } catch (e) {
    res.writeHead(500).end(String(e?.stack ?? e))
  }
}).listen(Number(process.env.PORT) || 8080)

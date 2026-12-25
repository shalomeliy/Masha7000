import { createHash } from 'node:crypto'
import { open, randomToken, seal } from '../crypto.js'
import { addDays, hoursOf, israelDay, makeFeedToken, type ShiftHours } from '../calendarFeed.js'
import { Drive, teamToken } from '../drive.js'
import { readEnv, type Env } from '../env.js'
import { clearCookie, clientIp, guarded, json, readCookie, readJson, sameOrigin, setCookie } from '../http.js'
import { kv } from '../kv.js'
import { overLimit } from '../rate.js'
import { requireManager } from '../session.js'
import { isCustomerId, readTeam, ROOT, teamKeys, teamOfFormCode } from '../team.js'
import type { StoredWorker } from '../v1/normalize.js'
import * as store from '../v1/store.js'
import { cleanAnswer, type ConstraintAnswer } from '../constraintForm.js'
import { readForm } from './calendar.js'

// The worker portal (docs/plans/worker-screens-PLAN.md, stage 1): a worker opens the group link /w/<code>, presses their
// own name, and sees their own shifts. The first phone to press a name holds it (a sealed cookie plus a record in the
// store); another phone asks the manager. Nothing here writes to the Drive.
//
// GET  /api/worker?c=<code>            public: { workers: [{ id, name }] } (404 when the link is closed or the portal is off)
// GET  /api/worker                     the worker's cookie: { status, firstName, shifts }
// POST /api/worker { action: 'claim', code, workerId }          public: picks a name
// POST /api/worker { action: 'seen', shiftId, mark }            the worker's cookie
// POST /api/worker { action: 'subscribe' }                      the worker's cookie: { token } for their calendar app
// POST /api/worker { action: 'leave' }                          the worker's cookie: this phone lets go of the name
// POST /api/worker { action: 'devices' | 'approve' | 'reject' | 'disconnect' }   signed-in managers
//
// Security (security-expert review 2026-12-25): the team and the worker come from the sealed cookie and the store, never
// from a request value; every POST needs the app's own Origin; the cookie is checked against the store on every request
// (the device record, the link's epoch, the worker still active); the phone's name for the manager is only text.

export const WORKER_COOKIE = '__Host-worker'
const COOKIE_DAYS = 365
const DEV_SECONDS = 400 * 86_400
const PEND_SECONDS = 2 * 86_400
const SEEN_SECONDS = 90 * 86_400
const DAYS_AHEAD = 14
const MAX_SEEN = 200

interface Cookie {
  k: 'wrk'
  t: string // team
  w: string // worker
  d: string // this phone's device id, made here
  e: string // the link's epoch when it was made
}
interface Device {
  d: string
  at: number
}
interface Pending extends Device {
  label: string
}
type SeenMap = Record<string, string>

const hash = (text: string) => createHash('sha256').update(text).digest('base64url').slice(0, 10)

/** "iPhone, Safari" from the user-agent. Text for the manager to read, never a decision. */
export function deviceLabel(ua: string | null): string {
  const u = ua ?? ''
  const os = /iPhone|iPad/.test(u) ? 'iPhone' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : '?'
  const browser = /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /FxiOS|Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '?'
  return `${os}, ${browser}`
}

async function readDevice(env: Env, keys: ReturnType<typeof teamKeys>, workerId: string) {
  return open<Device>(env.sessionKey, await kv.get(env, keys.wDev(workerId)))
}

interface Who {
  teamId: string
  keys: ReturnType<typeof teamKeys>
  worker: StoredWorker
  cookie: Cookie
  epoch: string
}

type Check = { who: Who } | { refuse: Response }

const NOT_IN = () => ({ refuse: json({ reason: 'not-in' }, 401, [clearCookie(WORKER_COOKIE)]) })

const workersCache = new Map<string, { at: number; list: StoredWorker[] }>()
const CACHE_MS = 30_000
/** For tests. */
export const clearWorkerCache = () => workersCache.clear()

/** The active workers of a team (30 seconds in memory, so a worker's pages do not each read the Drive). */
async function activeWorkers(env: Env, teamId: string): Promise<StoredWorker[] | null> {
  const hit = workersCache.get(teamId)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.list
  const drive = await teamToken(env, teamId)
  if (!('token' in drive)) return null
  const list = (await store.workers(new Drive(drive.token))).filter((w) => w.status !== 'inactive')
  if (workersCache.size > 200) workersCache.clear()
  workersCache.set(teamId, { at: Date.now(), list })
  return list
}

/** The cookie, checked against the store: the team exists and its portal is on, the link's epoch is the same, the worker is
 *  active, and this phone is still the one that holds the name (or the one waiting for it). */
async function check(env: Env, req: Request): Promise<Check & { pending?: boolean }> {
  const cookie = await open<Cookie>(env.sessionKey, readCookie(req, WORKER_COOKIE))
  if (!cookie || cookie.k !== 'wrk' || typeof cookie.w !== 'string' || typeof cookie.d !== 'string') return NOT_IN()
  if (cookie.t !== ROOT && !isCustomerId(cookie.t)) return NOT_IN()
  if (cookie.t !== ROOT && !(await readTeam(env, cookie.t))) return NOT_IN()
  const keys = teamKeys(cookie.t)
  const form = await readForm(env, keys)
  if (!form || form.portal !== true || form.epoch !== cookie.e) return NOT_IN()
  const workers = await activeWorkers(env, cookie.t)
  const worker = workers?.find((w) => w.id === cookie.w)
  if (!worker) return NOT_IN()
  const dev = await readDevice(env, keys, cookie.w)
  const who: Who = { teamId: cookie.t, keys, worker, cookie, epoch: form.epoch }
  if (dev && dev.d === cookie.d) return { who }
  const pend = await open<Pending>(env.sessionKey, await kv.get(env, keys.wPend(cookie.w)))
  if (pend && pend.d === cookie.d) return { who, pending: true }
  return NOT_IN()
}

async function shiftsOf(env: Env, who: Who) {
  const drive = await teamToken(env, who.teamId)
  if (!('token' in drive)) return null
  const d = new Drive(drive.token)
  const today = israelDay(new Date())
  const [kinds, all] = await Promise.all([store.readList(d, store.FILES.shiftKinds), store.shiftsBetween(d, today, addDays(today, DAYS_AHEAD))])
  const hours: ShiftHours[] = kinds.list.filter((k) => typeof k.id === 'string').map((k) => ({ id: String(k.id), startTime: k.startTime as string | undefined, endTime: k.endTime as string | undefined, endsNextDay: k.endsNextDay === true, thenJob: k.thenJob === true }))
  return all
    .filter((s) => !s.closure && s.date >= today && s.crew.some((c) => c.workerId === who.worker.id))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''))
    .map((s) => {
      const h = hoursOf(s, hours)
      const kind = hours.find((k) => k.id === s.shiftDefinitionId)
      const kindName = String(kinds.list.find((k) => k.id === s.shiftDefinitionId)?.name ?? '')
      const lodging = !s.urgent && kind?.thenJob ? { place: (s.lodging?.place ?? '').trim(), approved: s.lodging?.approved === true } : null
      const shown = {
        id: s.id,
        date: s.date,
        kind: kindName,
        startTime: h.startTime ?? null,
        endTime: h.endTime ?? null,
        endDate: h.endDate,
        location: s.location,
        job: s.jobDescription,
        next: s.nextJob ? { location: s.nextJob.location, job: s.nextJob.jobDescription } : null,
        lodging,
      }
      return { ...shown, stamp: hash(JSON.stringify(shown)) }
    })
}

const nameOf = (w: { firstName: string; lastName: string }) => `${w.firstName} ${w.lastName}`.trim()

// "האילוצים שלי" (docs/specs/worker-screens.md, stage 1ב): the worker sees his constraints, and sends next week's
// answers. Every portal answer waits for the manager (the owner's decision, 2026-12-25): it goes into the same queue
// as the weekly form's answers from another phone (`disputed`), so the manager's screen already accepts or removes it,
// and it never reaches the worker's card by itself.
const MAX_OPEN = 10
const todayAndNextWeek = () => {
  const today = israelDay(new Date())
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay()
  return { today, nextWeek: addDays(today, 7 - dow) }
}
async function myPending(env: Env, who: Who) {
  const all = await kv.members(env, who.keys.consSubs)
  const opened = await Promise.all(all.map(async (sealed) => ({ sealed, answer: await open<ConstraintAnswer>(env.sessionKey, sealed) })))
  return opened.filter((o): o is { sealed: string; answer: ConstraintAnswer } => o.answer !== null && o.answer.portal === true && o.answer.workerId === who.worker.id)
}
async function constraintsAction(env: Env, who: Who, body: Record<string, unknown>) {
  const { today, nextWeek } = todayAndNextWeek()
  const mine = await myPending(env, who)
  if (body.action === 'cons-list') {
    // The manager's notes (a pasted WhatsApp message, dictation) stay with the manager: only the shape of each constraint.
    const constraints = who.worker.constraints
      .filter((c) => c.when === 'always' || !c.to || c.to >= today)
      .map((c) => ({ id: c.id, kind: c.kind ?? null, when: c.when, from: c.from ?? null, to: c.to ?? null, weekdays: c.weekdays ?? null, nightsOnly: c.nightsOnly === true, part: c.part ?? null }))
    return json({
      nextWeek,
      constraints,
      pending: mine.map(({ answer: a }) => ({ id: a.id, weekStart: a.weekStart, days: a.days, notes: a.notes ?? '' })).sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    })
  }
  if (body.action === 'cons-cancel') {
    const found = typeof body.id === 'string' ? mine.find((o) => o.answer.id === body.id) : undefined
    if (found) await kv.remove(env, who.keys.consSubs, found.sealed)
    return json({ ok: true })
  }
  // cons-week: a new answer for next week replaces this worker's earlier waiting one for the same week.
  const cleaned = cleanAnswer(body)
  if (!cleaned) return json({ reason: 'bad-days' }, 400)
  const earlier = mine.filter((o) => o.answer.weekStart === nextWeek)
  if (mine.length - earlier.length >= MAX_OPEN) return json({ reason: 'too-many-open' }, 429)
  const answer: ConstraintAnswer = { id: randomToken(9), at: Date.now(), workerId: who.worker.id, weekStart: nextWeek, ...cleaned, disputed: true, portal: true }
  await kv.add(env, who.keys.consSubs, await seal(env.sessionKey, answer))
  for (const o of earlier) await kv.remove(env, who.keys.consSubs, o.sealed)
  return json({ ok: true, weekStart: nextWeek, id: answer.id })
}

export const GET = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  const params = new URL(req.url).searchParams
  const code = params.get('c')
  if (code) {
    if (await overLimit(env, 'wRead', `${clientIp(req)}:${code.slice(0, 20)}`)) return json({ reason: 'too-many' }, 429)
    const teamId = await teamOfFormCode(env, 'cal', code)
    const form = await readForm(env, teamKeys(teamId))
    if (!form || code !== form.code || form.portal !== true) return json({ reason: 'closed' }, 404)
    const list = await activeWorkers(env, teamId)
    if (!list) return json({ reason: 'unavailable' }, 503)
    // Only what picking a name needs: the full name, and an id to press.
    return json({ open: true, workers: list.map((w) => ({ id: w.id, name: nameOf(w) })).filter((w) => w.name).sort((a, b) => a.name.localeCompare(b.name, 'he')) })
  }
  if (await overLimit(env, 'wMe', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const c = await check(env, req)
  if ('refuse' in c) return c.refuse
  const { who } = c
  if (c.pending) return json({ status: 'pending', firstName: who.worker.firstName })
  const shifts = await shiftsOf(env, who)
  if (!shifts) return json({ reason: 'unavailable' }, 503)
  const seen = (await open<SeenMap>(env.sessionKey, await kv.get(env, who.keys.wSeen(who.worker.id)))) ?? {}
  await kv.set(env, who.keys.wLast(who.worker.id), String(Date.now()), SEEN_SECONDS)
  await kv.add(env, who.keys.wConn, who.worker.id)
  return json({
    status: 'in',
    firstName: who.worker.firstName,
    shifts: shifts.map((s) => ({ ...s, seen: seen[s.id] === s.stamp, updated: seen[s.id] !== undefined && seen[s.id] !== s.stamp })),
  })
})

export const POST = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (!sameOrigin(req, env.appOrigin)) return json({ reason: 'bad-origin' }, 403)
  const body = await readJson(req, 4_000)
  if (!body) return json({ reason: 'bad-body' }, 400)

  if (body.action === 'claim') {
    const ip = clientIp(req)
    if (await overLimit(env, 'wClaim', ip)) return json({ reason: 'too-many' }, 429)
    const teamId = await teamOfFormCode(env, 'cal', body.code)
    const keys = teamKeys(teamId)
    const form = await readForm(env, keys)
    if (!form || body.code !== form.code || form.portal !== true) return json({ reason: 'closed' }, 404)
    const list = await activeWorkers(env, teamId)
    const worker = typeof body.workerId === 'string' ? list?.find((w) => w.id === body.workerId) : undefined
    if (!worker) return json({ reason: 'unknown-worker' }, 404)
    const device = randomToken(18)
    const made = async (d: string) => setCookie(WORKER_COOKIE, await seal(env.sessionKey, { k: 'wrk', t: teamId, w: worker.id, d, e: form.epoch } satisfies Cookie), COOKIE_DAYS * 86_400)
    // A phone that already holds this name keeps it (pressing the same name again on it).
    const mine = await open<Cookie>(env.sessionKey, readCookie(req, WORKER_COOKIE))
    const held = await readDevice(env, keys, worker.id)
    if (mine && mine.k === 'wrk' && mine.t === teamId && mine.w === worker.id && held && held.d === mine.d) return json({ ok: true, status: 'in', firstName: worker.firstName }, 200, [await made(mine.d)])
    // The first phone to ask holds the name (set only if nobody does yet, then read back whose it is).
    await kv.setNew(env, keys.wDev(worker.id), await seal(env.sessionKey, { d: device, at: Date.now() } satisfies Device), DEV_SECONDS)
    const now = await readDevice(env, keys, worker.id)
    if (now && now.d === device) {
      await kv.add(env, keys.wConn, worker.id)
      return json({ ok: true, status: 'in', firstName: worker.firstName }, 200, [await made(device)])
    }
    // Someone else holds it: ask the manager. One waiting request per name, and three tries an hour.
    if (await overLimit(env, 'wClaimName', `${teamId}:${worker.id}`)) return json({ reason: 'too-many' }, 429)
    const waiting = await open<Pending>(env.sessionKey, await kv.get(env, keys.wPend(worker.id)))
    if (waiting) return json({ reason: 'busy' }, 409)
    await kv.set(env, keys.wPend(worker.id), await seal(env.sessionKey, { d: device, at: Date.now(), label: deviceLabel(req.headers.get('user-agent')) } satisfies Pending), PEND_SECONDS)
    await kv.add(env, keys.wConn, worker.id)
    return json({ ok: true, status: 'pending', firstName: worker.firstName }, 200, [await made(device)])
  }

  if (body.action === 'seen' || body.action === 'subscribe' || body.action === 'leave' || body.action === 'cons-list' || body.action === 'cons-week' || body.action === 'cons-cancel') {
    if (await overLimit(env, 'wMe', clientIp(req))) return json({ reason: 'too-many' }, 429)
    const c = await check(env, req)
    if ('refuse' in c) return c.refuse
    if (c.pending) return json({ reason: 'pending' }, 403)
    const { who } = c
    if (body.action === 'leave') {
      await kv.del(env, who.keys.wDev(who.worker.id), who.keys.wSeen(who.worker.id))
      await kv.remove(env, who.keys.wConn, who.worker.id)
      return json({ ok: true }, 200, [clearCookie(WORKER_COOKIE)])
    }
    if (body.action === 'cons-list' || body.action === 'cons-week' || body.action === 'cons-cancel') return constraintsAction(env, who, body)
    if (body.action === 'subscribe') return json({ ok: true, token: makeFeedToken(env.sessionKey, who.teamId, who.worker.id, who.epoch) })
    const shiftId = typeof body.shiftId === 'string' ? body.shiftId.slice(0, 80) : ''
    const stamp = typeof body.stamp === 'string' ? body.stamp.slice(0, 20) : ''
    if (!shiftId || !stamp) return json({ reason: 'bad-body' }, 400)
    // Only a shift of this worker can be marked, and with what it looks like now.
    const mine = (await shiftsOf(env, who))?.find((s) => s.id === shiftId)
    if (!mine || mine.stamp !== stamp) return json({ reason: 'changed' }, 409)
    const key = who.keys.wSeen(who.worker.id)
    const map = (await open<SeenMap>(env.sessionKey, await kv.get(env, key))) ?? {}
    const entries = Object.entries({ ...map, [shiftId]: stamp }).slice(-MAX_SEEN)
    await kv.set(env, key, await seal(env.sessionKey, Object.fromEntries(entries)), SEEN_SECONDS)
    return json({ ok: true })
  }

  // The manager's side.
  if (await overLimit(env, 'wManage', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  const teamId = gate.team.id
  const keys = teamKeys(teamId)
  const workerId = typeof body.workerId === 'string' ? body.workerId.slice(0, 80) : ''

  switch (body.action) {
    case 'devices': {
      const all = await activeWorkers(env, teamId)
      const ids = await kv.members(env, keys.wConn)
      const rows = await Promise.all(
        ids.map(async (id) => {
          const w = all?.find((x) => x.id === id)
          if (!w) return null
          const [dev, pend, last] = await Promise.all([readDevice(env, keys, id), open<Pending>(env.sessionKey, await kv.get(env, keys.wPend(id))), kv.get(env, keys.wLast(id))])
          if (!dev && !pend) return null
          return { workerId: id, name: nameOf(w), connected: Boolean(dev), pendingLabel: pend?.label ?? null, last: last ? Number(last) : null }
        }),
      )
      return json({ devices: rows.filter((r): r is NonNullable<typeof r> => r !== null).sort((a, b) => a.name.localeCompare(b.name, 'he')) })
    }
    case 'approve': {
      const pend = await open<Pending>(env.sessionKey, await kv.get(env, keys.wPend(workerId)))
      if (!pend) return json({ reason: 'nothing-waiting' }, 404)
      await kv.set(env, keys.wDev(workerId), await seal(env.sessionKey, { d: pend.d, at: Date.now() } satisfies Device), DEV_SECONDS)
      await kv.del(env, keys.wPend(workerId), keys.wSeen(workerId))
      return json({ ok: true })
    }
    case 'reject':
      await kv.del(env, keys.wPend(workerId))
      return json({ ok: true })
    case 'disconnect':
      // The name is free again: the next phone to press it holds it.
      await kv.del(env, keys.wDev(workerId), keys.wPend(workerId), keys.wSeen(workerId))
      await kv.remove(env, keys.wConn, workerId)
      return json({ ok: true })
    default:
      return json({ reason: 'bad-action' }, 400)
  }
})

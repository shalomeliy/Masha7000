import { open, randomToken, seal } from '../crypto.js'
import { addDays, buildIcs, eventOf, israelDay, makeFeedToken, readFeedToken, type ShiftHours } from '../calendarFeed.js'
import { phoneDigits } from '../constraintForm.js'
import { Drive, teamToken } from '../drive.js'
import { readEnv, type Env } from '../env.js'
import { clientIp, guarded, json, readJson, sameOrigin } from '../http.js'
import { kv } from '../kv.js'
import { overLimit } from '../rate.js'
import { requireManager } from '../session.js'
import { isCustomerId, linkFormCode, ROOT, teamKeys, teamOfFormCode, unlinkFormCode } from '../team.js'
import * as store from '../v1/store.js'

// The workers' calendar link: the manager shares one link (/calendar/<code>) in the workers' WhatsApp
// group. A worker presses their own name there (the names come from the workers in the manager's
// Drive, read by the server; a mobile number also works) and gets a private subscription address. Their calendar
// app (Google, iPhone, Outlook) subscribes to it and keeps their own shifts up to date by itself.
//
// GET  /api/calendar?c=<code>                  public: { workers: [{ id, name }] }, 404 when closed
// GET  /api/calendar?t=<token>                 public: the worker's calendar (ICS), 404 when the link is closed or renewed
// POST /api/calendar { action: 'submit', code, workerId | phone }   public: { firstName, token }
// POST /api/calendar { action: 'open' | 'close' | 'status' | 'renew' }   signed-in managers
//
// Per-team, as the other forms (api/_lib/team.ts): a manager's action uses his session's team, a
// public code finds its team only from the server's record, and a feed token is signed by the server,
// so the team in it was put there by this server.
// Each shift event holds the place, the job description and the hours; never other workers.

export interface Form {
  code: string
  /** Changes on "renew": every address given out before stops working. */
  epoch: string
  /** The worker portal is on (worker screens, 2026-12-25): subscription addresses come only from a worker's own locked device. */
  portal?: true
}

export const readForm = async (env: Env, keys: ReturnType<typeof teamKeys>) => open<Form>(env.sessionKey, await kv.get(env, keys.calForm))

const PAST_DAYS = 7
const AHEAD_DAYS = 120
const CACHE_MS = 5 * 60 * 1000
const cache = new Map<string, { at: number; ics: string }>()

const ics = (body: string) =>
  new Response(body, { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300', 'Content-Disposition': 'inline; filename="smartshift.ics"' } })
const notFound = () => new Response('not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } })

async function feed(env: Env, req: Request, tokenText: string): Promise<Response> {
  if (await overLimit(env, 'calFeed', clientIp(req))) return new Response('too many', { status: 429 })
  const t = readFeedToken(env.sessionKey, tokenText)
  if (!t || (t.teamId !== ROOT && !isCustomerId(t.teamId))) return notFound()
  const keys = teamKeys(t.teamId)
  const form = await readForm(env, keys)
  if (!form || form.epoch !== t.epoch) return notFound()
  const hit = cache.get(tokenText)
  if (hit && Date.now() - hit.at < CACHE_MS) return ics(hit.ics)
  const drive = await teamToken(env, t.teamId)
  if (!('token' in drive)) return new Response('unavailable', { status: 503 })
  const d = new Drive(drive.token)
  const now = new Date()
  const today = israelDay(now)
  const [workers, kinds, shifts] = await Promise.all([
    store.workers(d),
    store.readList(d, store.FILES.shiftKinds),
    store.shiftsBetween(d, addDays(today, -PAST_DAYS), addDays(today, AHEAD_DAYS)),
  ])
  const worker = workers.find((w) => w.id === t.workerId)
  const hours: ShiftHours[] = kinds.list
    .filter((k) => typeof k.id === 'string')
    .map((k) => ({ id: String(k.id), startTime: k.startTime as string | undefined, endTime: k.endTime as string | undefined, endsNextDay: k.endsNextDay === true, thenJob: k.thenJob === true }))
  const mine = worker && worker.status !== 'inactive' ? shifts.filter((s) => !s.closure && s.crew.some((c) => c.workerId === worker.id)) : []
  const events = mine.map((s) => eventOf(s, hours)).filter((e): e is NonNullable<typeof e> => e !== null)
  const body = buildIcs('SmartShift', events, now)
  if (cache.size > 500) cache.clear()
  cache.set(tokenText, { at: Date.now(), ics: body })
  return ics(body)
}

export const GET = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  const params = new URL(req.url).searchParams
  const tokenText = params.get('t')
  if (tokenText) return feed(env, req, tokenText)
  if (await overLimit(env, 'calRead', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const code = params.get('c')
  const teamId = await teamOfFormCode(env, 'cal', code)
  const form = await readForm(env, teamKeys(teamId))
  if (!form || !code || code !== form.code) return json({ reason: 'closed' }, 404)
  // With the portal on, the names are listed only there (api/_lib/routes/worker.ts); this page sends the worker on.
  if (form.portal) return json({ open: true, portal: true })
  // The names the worker picks from (the manager's choice, 2026-12-23): active workers, full name, nothing else.
  const drive = await teamToken(env, teamId)
  if (!('token' in drive)) return json({ reason: 'unavailable' }, 503)
  const list = (await store.workers(new Drive(drive.token))).filter((w) => w.status !== 'inactive')
  const workers = list.map((w) => ({ id: w.id, name: `${w.firstName} ${w.lastName}`.trim() })).filter((w) => w.name).sort((a, b) => a.name.localeCompare(b.name, 'he'))
  return json({ open: true, workers })
})

export const POST = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (!sameOrigin(req, env.appOrigin)) return json({ reason: 'bad-origin' }, 403)
  const body = await readJson(req, 4_000)
  if (!body) return json({ reason: 'bad-body' }, 400)

  if (body.action === 'submit') {
    if (await overLimit(env, 'calSubmit', clientIp(req))) return json({ reason: 'too-many' }, 429)
    const teamId = await teamOfFormCode(env, 'cal', body.code)
    const form = await readForm(env, teamKeys(teamId))
    if (!form || body.code !== form.code) return json({ reason: 'closed' }, 404)
    // With the portal on, anyone holding the group link could take every worker's address here: not any more.
    if (form.portal) return json({ reason: 'use-portal' }, 410)
    const drive = await teamToken(env, teamId)
    if (!('token' in drive)) return json({ reason: 'unavailable' }, 503)
    const all = (await store.workers(new Drive(drive.token))).filter((w) => w.status !== 'inactive')
    // The worker picks their own name (the manager's choice, 2026-12-23); a mobile number still works.
    const phone = phoneDigits(body.phone)
    const found = typeof body.workerId === 'string' ? all.filter((w) => w.id === body.workerId) : /^05\d{8}$/.test(phone) ? all.filter((w) => phoneDigits(w.mobilePhone) === phone) : []
    // Two workers with one number: refuse rather than guess whose calendar it is.
    if (found.length !== 1) return json({ reason: 'unknown-worker' }, 404)
    return json({ ok: true, firstName: found[0].firstName, token: makeFeedToken(env.sessionKey, teamId, found[0].id, form.epoch) })
  }

  if (await overLimit(env, 'calManage', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  const teamId = gate.team.id
  const keys = teamKeys(teamId)
  const current = await readForm(env, keys)

  switch (body.action) {
    case 'status':
      return json({ code: current?.code ?? null, portal: current?.portal === true })
    case 'open': {
      // Opening again keeps the same link (already in the group) and every address already given out.
      const next: Form = current ?? { code: randomToken(12), epoch: randomToken(6) }
      if (!current) {
        await kv.set(env, keys.calForm, await seal(env.sessionKey, next))
        await linkFormCode(env, 'cal', next.code, teamId)
      }
      return json({ code: next.code, portal: next.portal === true })
    }
    case 'portal': {
      // Turning the portal on: a new epoch, so every address given out before stops (the owner's choice, 2026-12-25).
      // Workers get theirs again from the portal, from their own phone.
      if (!current) return json({ reason: 'no-link' }, 400)
      await kv.set(env, keys.calForm, await seal(env.sessionKey, { code: current.code, epoch: randomToken(6), portal: true } satisfies Form))
      return json({ code: current.code, portal: true })
    }
    case 'renew': {
      // A new link and new addresses: whoever got the old ones (a worker who left) is out.
      await unlinkFormCode(env, 'cal', current?.code)
      const next: Form = { code: randomToken(12), epoch: randomToken(6), ...(current?.portal ? { portal: true as const } : {}) }
      await kv.set(env, keys.calForm, await seal(env.sessionKey, next))
      await linkFormCode(env, 'cal', next.code, teamId)
      return json({ code: next.code })
    }
    case 'close':
      await unlinkFormCode(env, 'cal', current?.code)
      await kv.del(env, keys.calForm)
      return json({ code: null })
    default:
      return json({ reason: 'bad-action' }, 400)
  }
})

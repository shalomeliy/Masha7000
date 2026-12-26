import { beforeEach, describe, expect, it, vi } from 'vitest'

// The worker portal end to end, with the store and the Drive faked: the manager turns it on, a worker presses their name,
// a second phone waits for the manager, and the pages show only that worker's own shifts.

const KEY = Buffer.alloc(32, 9).toString('base64')
const ORIGIN = 'https://app.test'
const mem = new Map<string, string>()
const sets = new Map<string, Set<string>>()
const state = { team: 'root', active: ['w1', 'w2'], jobText: 'משימה של דני', cons: [] as object[] }

vi.mock('./env.js', () => ({ readEnv: () => ({ sessionKey: KEY, appOrigin: ORIGIN, ownerEmail: 'o@x.com', clientId: '', clientSecret: '', kvUrl: '', kvToken: '' }) }))
vi.mock('./rate.js', async (orig) => ({ ...(await orig<object>()), overLimit: async () => false }))
vi.mock('./kv.js', async (orig) => ({
  ...(await orig<object>()),
  kv: {
    get: async (_e: unknown, k: string) => mem.get(k) ?? null,
    set: async (_e: unknown, k: string, v: string) => void mem.set(k, v),
    setNew: async (_e: unknown, k: string, v: string) => void (mem.has(k) || mem.set(k, v)),
    del: async (_e: unknown, ...ks: string[]) => ks.forEach((k) => mem.delete(k)),
    add: async (_e: unknown, k: string, v: string) => void sets.set(k, (sets.get(k) ?? new Set()).add(v)),
    remove: async (_e: unknown, k: string, v: string) => void sets.get(k)?.delete(v),
    members: async (_e: unknown, k: string) => [...(sets.get(k) ?? [])],
    isMember: async (_e: unknown, k: string, v: string) => sets.get(k)?.has(v) ?? false,
  },
}))
vi.mock('./session.js', () => ({ requireManager: async () => ({ session: {}, team: { id: state.team } }) }))
vi.mock('./drive.js', () => ({ Drive: class {}, teamToken: async () => ({ token: 't', expiresIn: 3000 }) }))
vi.mock('./v1/store.js', () => ({
  FILES: { shiftKinds: 'k' },
  workers: async () => [
    { id: 'w1', firstName: 'דני', lastName: 'א', mobilePhone: '0501112222', status: state.active.includes('w1') ? 'active' : 'inactive', certificationIds: [], constraints: state.cons },
    { id: 'w2', firstName: 'רינה', lastName: 'ב', mobilePhone: '0503334444', status: state.active.includes('w2') ? 'active' : 'inactive', certificationIds: [], constraints: [] },
  ],
  readList: async () => ({ list: [{ id: 'day', name: 'יום', startTime: '07:00', endTime: '16:00' }, { id: 'plus', name: 'לינה', startTime: '07:00', endTime: '16:00', endsNextDay: true, thenJob: true }] }),
  shiftsBetween: async (_d: unknown, from: string) => [
    { id: 's1', date: from, shiftDefinitionId: 'day', location: 'ערד', jobDescription: state.jobText, crew: [{ workerId: 'w1' }], staffing: [] },
    { id: 's2', date: from, shiftDefinitionId: 'plus', location: 'עכו', jobDescription: 'של רינה', crew: [{ workerId: 'w2' }], staffing: [], lodging: { place: 'מלון דן', approved: true } },
    { id: 's3', date: from, location: 'חיפה', jobDescription: 'סגורה', crew: [{ workerId: 'w1' }], staffing: [], closure: { outcome: 'done' } },
  ],
}))

const calendar = await import('./routes/calendar.js')
const worker = await import('./routes/worker.js')
const { readFeedToken } = await import('./calendarFeed.js')
const { seal } = await import('./crypto.js')
const { teamKeys, ROOT } = await import('./team.js')

const calPost = (body: object) => calendar.POST(new Request(`${ORIGIN}/api/calendar`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const wPost = (body: object, cookie?: string, origin: string | null = ORIGIN) =>
  worker.POST(new Request(`${ORIGIN}/api/worker`, { method: 'POST', headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json', ...(cookie ? { cookie } : {}), 'user-agent': 'Mozilla/5.0 (iPhone) Safari/604.1' }, body: JSON.stringify(body) }))
const wGet = (cookie?: string, query = '') => worker.GET(new Request(`${ORIGIN}/api/worker${query}`, { headers: cookie ? { cookie } : {} }))
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]

beforeEach(() => {
  worker.clearWorkerCache()
  mem.clear()
  sets.clear()
  state.team = 'root'
  state.active = ['w1', 'w2']
  state.jobText = 'משימה של דני'
  state.cons = []
})

async function portalOn() {
  const { code } = (await (await calPost({ action: 'open' })).json()) as { code: string }
  await calPost({ action: 'portal' })
  return code
}
const claim = (code: string, workerId: string, cookie?: string) => wPost({ action: 'claim', code, workerId }, cookie)

describe('opening', () => {
  it('is closed until the manager turns the portal on, and the names list holds only names', async () => {
    const { code } = (await (await calPost({ action: 'open' })).json()) as { code: string }
    expect((await wGet(undefined, `?c=${code}`)).status).toBe(404)
    expect((await claim(code, 'w1')).status).toBe(404)
    await calPost({ action: 'portal' })
    const listed = (await (await wGet(undefined, `?c=${code}`)).json()) as { workers: { id: string; name: string }[] }
    expect(listed.workers).toEqual([{ id: 'w1', name: 'דני א' }, { id: 'w2', name: 'רינה ב' }])
    expect(JSON.stringify(listed)).not.toContain('050')
  })

  it('every action that changes something needs the app\'s own Origin', async () => {
    const code = await portalOn()
    expect((await wPost({ action: 'claim', code, workerId: 'w1' }, undefined, null)).status).toBe(403)
    expect((await wPost({ action: 'claim', code, workerId: 'w1' }, undefined, 'https://evil.test')).status).toBe(403)
    expect((await wPost({ action: 'devices' }, undefined, null)).status).toBe(403)
  })
})

describe('a worker and their phone', () => {
  it('the first phone holds the name and sees only its own open shifts, with the lodging when the job type has it', async () => {
    const code = await portalOn()
    const res = await claim(code, 'w1')
    expect(((await res.json()) as { status: string }).status).toBe('in')
    const cookie = cookieOf(res)
    expect(res.headers.get('set-cookie')).toMatch(/__Host-worker=.*HttpOnly.*Secure.*SameSite=Lax/s)
    const me = (await (await wGet(cookie)).json()) as { shifts: { id: string; location: string; seen: boolean }[] }
    expect(me.shifts.map((s) => s.id)).toEqual(['s1'])
    const text = JSON.stringify(me)
    expect(text).not.toContain('רינה')
    expect(text).not.toContain('סגורה')
    const rina = cookieOf(await claim(code, 'w2'))
    const hers = (await (await wGet(rina)).json()) as { shifts: { id: string; lodging: { place: string; approved: boolean } | null }[] }
    expect(hers.shifts).toEqual([expect.objectContaining({ id: 's2', lodging: { place: 'מלון דן', approved: true } })])
  })

  it('a second phone waits for the manager, then holds the name and the first one is out', async () => {
    const code = await portalOn()
    const first = cookieOf(await claim(code, 'w1'))
    const second = await claim(code, 'w1')
    expect(((await second.json()) as { status: string }).status).toBe('pending')
    const waiting = cookieOf(second)
    expect(((await (await wGet(waiting)).json()) as { status: string }).status).toBe('pending')
    expect((await (await wPost({ action: 'devices' })).json() as { devices: { pendingLabel: string | null }[] }).devices[0].pendingLabel).toBe('iPhone, Safari')
    // The waiting phone sees no shifts and cannot mark anything.
    expect((await wPost({ action: 'subscribe' }, waiting)).status).toBe(403)
    expect((await claim(code, 'w1', undefined)).status).toBe(409) // a third phone: one request at a time
    expect((await wPost({ action: 'approve', workerId: 'w1' })).status).toBe(200)
    expect(((await (await wGet(waiting)).json()) as { status: string }).status).toBe('in')
    expect((await wGet(first)).status).toBe(401)
  })

  it('"disconnect" frees the name for the next phone, "reject" drops a waiting one', async () => {
    const code = await portalOn()
    const first = cookieOf(await claim(code, 'w1'))
    const second = cookieOf(await claim(code, 'w1'))
    await wPost({ action: 'reject', workerId: 'w1' })
    expect((await wGet(second)).status).toBe(401)
    expect((await wGet(first)).status).toBe(200)
    await wPost({ action: 'disconnect', workerId: 'w1' })
    expect((await wGet(first)).status).toBe(401)
    expect(((await (await claim(code, 'w1')).json()) as { status: string }).status).toBe('in')
  })

  it('a worker who was removed, a link that was renewed or closed, and a forged cookie all read as not signed in', async () => {
    const code = await portalOn()
    const cookie = cookieOf(await claim(code, 'w1'))
    const forged = `__Host-worker=${await seal(Buffer.alloc(32, 1).toString('base64'), { k: 'wrk', t: 'root', w: 'w1', d: 'x', e: 'y' })}`
    expect((await wGet(forged)).status).toBe(401)
    expect((await wGet('__Host-worker=garbage')).status).toBe(401)
    await calPost({ action: 'renew' })
    expect((await wGet(cookie)).status).toBe(401)
    // A renewed link keeps the portal on, with a new code.
    const code2 = ((await (await calPost({ action: 'status' })).json()) as { code: string }).code
    const c2 = cookieOf(await claim(code2, 'w1'))
    expect((await wGet(c2)).status).toBe(200)
    // The server keeps the list of active workers for 30 seconds; after that a removed worker is out.
    state.active = ['w2']
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 60_000)
    expect((await wGet(c2)).status).toBe(401)
    vi.useRealTimers()
  })

  it('a worker letting go ("leave") frees the name', async () => {
    const code = await portalOn()
    const cookie = cookieOf(await claim(code, 'w1'))
    expect((await wPost({ action: 'leave' }, cookie)).status).toBe(200)
    expect((await wGet(cookie)).status).toBe(401)
  })
})

describe('seen', () => {
  it('"ראיתי" holds for what the shift looked like, and a change shows as updated', async () => {
    const code = await portalOn()
    const cookie = cookieOf(await claim(code, 'w1'))
    const one = ((await (await wGet(cookie)).json()) as { shifts: { id: string; stamp: string }[] }).shifts[0]
    expect((await wPost({ action: 'seen', shiftId: one.id, stamp: 'old' }, cookie)).status).toBe(409)
    expect((await wPost({ action: 'seen', shiftId: 's2', stamp: one.stamp }, cookie)).status).toBe(409) // someone else's shift
    expect((await wPost({ action: 'seen', shiftId: one.id, stamp: one.stamp }, cookie)).status).toBe(200)
    expect(((await (await wGet(cookie)).json()) as { shifts: { seen: boolean }[] }).shifts[0].seen).toBe(true)
    state.jobText = 'משימה אחרת'
    const after = ((await (await wGet(cookie)).json()) as { shifts: { seen: boolean; updated: boolean }[] }).shifts[0]
    expect([after.seen, after.updated]).toEqual([false, true])
  })
})

describe('the old calendar link', () => {
  it('with the portal on, the group link no longer hands out addresses, and the old addresses stop', async () => {
    const { code } = (await (await calPost({ action: 'open' })).json()) as { code: string }
    const old = ((await (await calPost({ action: 'submit', code, workerId: 'w1' })).json()) as { token: string }).token
    expect((await calendar.GET(new Request(`${ORIGIN}/api/calendar?t=${old}`))).status).toBe(200)
    await calPost({ action: 'portal' })
    expect((await calendar.GET(new Request(`${ORIGIN}/api/calendar?t=${old}`))).status).toBe(404)
    expect((await calPost({ action: 'submit', code, workerId: 'w1' })).status).toBe(410)
  })

  it('a worker gets an address only from their own phone, and it serves their shifts', async () => {
    const code = await portalOn()
    const cookie = cookieOf(await claim(code, 'w1'))
    const { token } = (await (await wPost({ action: 'subscribe' }, cookie)).json()) as { token: string }
    expect(readFeedToken(KEY, token)).toMatchObject({ teamId: 'root', workerId: 'w1' })
    const ics = (await (await calendar.GET(new Request(`${ORIGIN}/api/calendar?t=${token}`))).text()).replace(/\r\n /g, '')
    expect(ics).toContain('s1@smartshift')
    expect(ics).not.toContain('s2@smartshift')
    expect((await wPost({ action: 'subscribe' })).status).toBe(401)
  })
})

describe('my constraints (stage 1ב)', () => {
  const week = (...cells: [number, string][]) => {
    const days = Array(7).fill('')
    for (const [i, t] of cells) days[i] = t
    return days
  }
  const queue = () => [...(sets.get(teamKeys(ROOT).consSubs) ?? [])]
  async function signedIn(workerId = 'w1') {
    const code = await portalOn()
    return cookieOf(await claim(code, workerId))
  }

  it('lists my constraints without the manager\'s notes, and not the ones that are over', async () => {
    state.cons = [
      { id: 'c1', kind: 'vacation', when: 'dates', from: '2999-01-01', to: '2999-01-05', note: 'הודעה מודבקת פנימית' },
      { id: 'c2', when: 'dates', from: '2000-01-01', to: '2000-01-02' },
      { id: 'c3', when: 'weekdays', weekdays: [5], part: 'evening' },
    ]
    const cookie = await signedIn()
    const out = (await (await wPost({ action: 'cons-list' }, cookie)).json()) as { constraints: { id: string }[]; nextWeek: string }
    expect(out.constraints.map((c) => c.id)).toEqual(['c1', 'c3'])
    expect(JSON.stringify(out)).not.toContain('פנימית')
    expect(new Date(`${out.nextWeek}T00:00:00Z`).getUTCDay()).toBe(0)
  })

  it('an answer for next week waits for the manager, as a disputed answer, and a second one replaces it', async () => {
    const cookie = await signedIn()
    const first = await wPost({ action: 'cons-week', days: week([0, 'לא יכול כל היום']), notes: 'חתונה' }, cookie)
    expect(first.status).toBe(200)
    await wPost({ action: 'cons-week', days: week([2, 'בלי לילה']) }, cookie)
    expect(queue()).toHaveLength(1)
    const stored = (await (await import('./crypto.js')).open<{ disputed?: boolean; portal?: boolean; workerId: string; days: string[] }>(KEY, queue()[0]))!
    expect(stored).toMatchObject({ disputed: true, portal: true, workerId: 'w1' })
    expect(stored.days[2]).toBe('בלי לילה')
    const listed = (await (await wPost({ action: 'cons-list' }, cookie)).json()) as { pending: { id: string }[] }
    expect(listed.pending).toHaveLength(1)
  })

  it('refuses a wrong shape, a pending phone, and no cookie', async () => {
    const cookie = await signedIn()
    expect((await wPost({ action: 'cons-week', days: ['x'] }, cookie)).status).toBe(400)
    expect((await wPost({ action: 'cons-week', days: week() })).status).toBe(401)
    const code = await portalOn()
    const waiting = cookieOf(await claim(code, 'w1'))
    expect((await wPost({ action: 'cons-week', days: week() }, waiting)).status).toBe(403)
  })

  it('a worker cancels only an answer of their own', async () => {
    const code = await portalOn()
    const dani = cookieOf(await claim(code, 'w1'))
    const rina = cookieOf(await claim(code, 'w2'))
    await wPost({ action: 'cons-week', days: week([1, 'לא יכול כל היום']) }, dani)
    const id = ((await (await wPost({ action: 'cons-list' }, dani)).json()) as { pending: { id: string }[] }).pending[0].id
    expect(((await (await wPost({ action: 'cons-list' }, rina)).json()) as { pending: unknown[] }).pending).toEqual([])
    await wPost({ action: 'cons-cancel', id }, rina)
    expect(queue()).toHaveLength(1)
    await wPost({ action: 'cons-cancel', id }, dani)
    expect(queue()).toHaveLength(0)
  })
})

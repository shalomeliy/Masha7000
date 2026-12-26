import { tx } from '../i18n'

// The worker portal (api/_lib/routes/worker.ts, docs/plans/worker-screens-PLAN.md stage 1): the page a worker opens from the
// WhatsApp link. Only calls; the pages are in src/pages/worker/.

export const portalUrl = (code: string, origin = window.location.origin) => `${origin}/w/${code}`
/** The link's code when this page is the worker portal (/w/<code>), else null. */
export const portalCodeOf = (pathname: string) => /^\/w\/([\w-]{8,64})\/?$/.exec(pathname)?.[1] ?? null

export const portalMessage = (url: string) =>
  tx('שלום לכולם, הנה המקום שלכם לראות את המשמרות. נא ללחוץ על הקישור, ללחוץ על השם שלכם, ולהוסיף ליומן בטלפון:\n{url}', { url })

const REASONS: Record<string, string> = {
  closed: tx('הקישור הזה כבר סגור. בקש מהמנהל קישור חדש.'),
  'unknown-worker': tx('השם הזה כבר לא ברשימה. פנה למנהל.'),
  'too-many': tx('יותר מדי ניסיונות. נסה שוב בעוד שעה.'),
  unavailable: tx('משהו השתבש. נסה שוב בעוד רגע.'),
  busy: tx('כבר יש בקשת כניסה ממתינה לשם הזה. פנה למנהל.'),
  'too-many-open': tx('יש לך כבר הרבה בקשות שממתינות למנהל. חכה שיטפל בהן.'),
  'bad-days': tx('משהו השתבש. נסה שוב בעוד רגע.'),
  changed: tx('המשמרת השתנתה. הדף מתרענן.'),
  'no-session': tx('החיבור במכשיר הזה נגמר. צריך להתחבר שוב.'),
  'not-configured': tx('הטופס עובד רק באתר החי של האפליקציה.'),
}

export class PortalError extends Error {
  reason: string
  status: number
  constructor(message: string, reason: string, status: number) {
    super(message)
    this.reason = reason
    this.status = status
  }
}

async function call<T>(init: RequestInit, query = ''): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/worker${query}`, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...init })
  } catch {
    throw new PortalError(tx('אין חיבור לאינטרנט. נסה שוב.'), 'offline', 0)
  }
  const data = (await res.json().catch(() => ({}))) as T & { reason?: string }
  if (!res.ok) throw new PortalError(REASONS[data.reason ?? ''] ?? tx('משהו השתבש. נסה שוב בעוד רגע.'), data.reason ?? 'error', res.status)
  return data
}
const post = <T>(body: object) => call<T>({ method: 'POST', body: JSON.stringify(body) })

export interface PortalWorker {
  id: string
  name: string
}
export interface PortalShift {
  id: string
  date: string
  kind: string
  startTime: string | null
  endTime: string | null
  endDate: string
  location: string
  job: string
  next: { location: string; job: string } | null
  lodging: { place: string; approved: boolean } | null
  stamp: string
  seen: boolean
  updated: boolean
}
export type PortalMe = { status: 'pending'; firstName: string } | { status: 'in'; firstName: string; shifts: PortalShift[] }

export const readNames = (code: string) => call<{ open: true; workers: PortalWorker[] }>({ method: 'GET' }, `?c=${encodeURIComponent(code)}`)
export const readMe = () => call<PortalMe>({ method: 'GET' })
export const claimName = (code: string, workerId: string) => post<{ ok: true; status: 'in' | 'pending'; firstName: string }>({ action: 'claim', code, workerId })
export const markSeen = (shiftId: string, stamp: string) => post<{ ok: true }>({ action: 'seen', shiftId, stamp })
export const subscribeToken = () => post<{ ok: true; token: string }>({ action: 'subscribe' })
export const leave = () => post<{ ok: true }>({ action: 'leave' })

/** My constraints (stage 1ב): what is on my card, and what I sent that waits for the manager. */
export interface MyConstraint {
  id: string
  kind: 'vacation' | 'study' | 'reserve' | 'course' | 'sick' | null
  when: 'dates' | 'weekdays' | 'always'
  from: string | null
  to: string | null
  weekdays: number[] | null
  nightsOnly: boolean
  part: 'morning' | 'noon' | 'evening' | null
}
export interface PendingWeek {
  id: string
  weekStart: string
  days: string[]
  notes: string
}
export const listConstraints = () => post<{ nextWeek: string; constraints: MyConstraint[]; pending: PendingWeek[] }>({ action: 'cons-list' })
export const sendWeek = (days: string[], notes: string) => post<{ ok: true; weekStart: string }>({ action: 'cons-week', days, notes })
export const cancelPending = (id: string) => post<{ ok: true }>({ action: 'cons-cancel', id })

/** The manager's side. */
export interface DeviceRow {
  workerId: string
  name: string
  connected: boolean
  pendingLabel: string | null
  last: number | null
}
export const listDevices = () => post<{ devices: DeviceRow[] }>({ action: 'devices' })
export const decideDevice = (action: 'approve' | 'reject' | 'disconnect', workerId: string) => post<{ ok: true }>({ action, workerId })

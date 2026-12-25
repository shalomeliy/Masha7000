import { tx } from '../i18n'

// The workers' calendar link (api/_lib/routes/calendar.ts): the manager sends one link to the group, each
// worker types their mobile number and adds their own shifts to the calendar of their phone, which then
// keeps them up to date by itself.

export const calendarLinkUrl = (code: string, origin = window.location.origin) => `${origin}/calendar/${code}`

/** The link's code when this page is the worker's calendar page (/calendar/<code>), else null. */
export const calendarCodeOf = (pathname: string) => /^\/calendar\/([\w-]{8,64})\/?$/.exec(pathname)?.[1] ?? null

export const calendarMessage = (url: string) =>
  tx('שלום לכולם, כדי שהמשמרות שלכם יופיעו לבד ביומן בטלפון, נא ללחוץ על הקישור, ללחוץ על השם שלכם ולהוסיף ליומן:\n{url}', { url })

/** The subscription address of one worker's calendar. */
export const feedUrl = (token: string, origin = window.location.origin) => `${origin}/api/calendar?t=${encodeURIComponent(token)}`
/** webcal:// opens the phone's own calendar app (iPhone, Outlook, most Android). */
export const webcalUrl = (token: string, origin = window.location.origin) => feedUrl(token, origin).replace(/^https?:/, 'webcal:')
/** Google Calendar's "add by address" page. */
export const googleAddUrl = (token: string, origin = window.location.origin) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl(token, origin))}`

const REASONS: Record<string, string> = {
  closed: tx('הקישור הזה כבר סגור. בקש מהמנהל קישור חדש.'),
  'unknown-worker': tx('השם הזה כבר לא ברשימה. פנה למנהל.'),
  'too-many': tx('יותר מדי ניסיונות. נסה שוב בעוד שעה.'),
  unavailable: tx('משהו השתבש. נסה שוב בעוד רגע.'),
  'no-session': tx('החיבור במכשיר הזה נגמר. צריך להתחבר שוב.'),
  'not-allowed': tx('אין לך הרשאה לזה.'),
  'not-configured': tx('הטופס עובד רק באתר החי של האפליקציה.'),
}

async function call<T>(init: RequestInit, query = ''): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/calendar${query}`, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...init })
  } catch {
    throw new Error(tx('אין חיבור לאינטרנט. נסה שוב.'))
  }
  const data = (await res.json().catch(() => ({}))) as T & { reason?: string }
  if (!res.ok) throw new Error(REASONS[data.reason ?? ''] ?? tx('משהו השתבש. נסה שוב בעוד רגע.'))
  return data
}
const post = <T>(body: object) => call<T>({ method: 'POST', body: JSON.stringify(body) })

export interface CalendarWorker {
  id: string
  name: string
}
export const readCalendarLink = (code: string) => call<{ open: true; portal?: true; workers: CalendarWorker[] }>({ method: 'GET' }, `?c=${encodeURIComponent(code)}`)
export const joinCalendar = (code: string, workerId: string) => post<{ ok: true; firstName: string; token: string }>({ action: 'submit', code, workerId })
/** The manager's side: open (keeps the link and the addresses given out), new link, close. */
export const openCalendarLink = () => post<{ code: string; portal: boolean }>({ action: 'open' })
export const renewCalendarLink = () => post<{ code: string; portal?: boolean }>({ action: 'renew' })
export const closeCalendarLink = () => post<{ code: null }>({ action: 'close' })
/** Turns the worker portal on: the link becomes /w/<code> and every address given out before stops. */
export const openPortal = () => post<{ code: string; portal: true }>({ action: 'portal' })
export const calendarStatus = () => post<{ code: string | null; portal: boolean }>({ action: 'status' })

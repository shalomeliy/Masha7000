import type { AuditEntry, AuditEvent } from './audit.js'
import type { Env } from './env.js'
import { FEEDBACK_TO_DEFAULT, sendFeedback, type FeedbackMail } from './feedback.js'
import { overLimit } from './rate.js'

// One short email to the owner when a suspicious security event is logged (spec: docs/specs/security-alert-email.md).
// It reuses the Resend key and recipient of the feature-request mail. Plain text only; nothing here holds a
// code, token, cookie or full address (the entry's address is already shortened). Sending never breaks the
// request that caused it.

/** The events worth a mail, with the words the owner reads. Ordinary sign-ins and correct codes are not here. */
export const ALERT_EVENTS: Partial<Record<AuditEvent, string>> = {
  'mfa-locked': 'נעילה אחרי קודי אימות שגויים',
  'signin-refused': 'ניסיון כניסה שנדחה',
  'recovery-used': 'נעשה שימוש בקוד שחזור',
  'mfa-reset': 'אופס האימות הדו-שלבי של משתמש',
  'apikey-create': 'נוצר מפתח API',
  'access-add': 'נוספה גישה לאפליקציה',
}

/** Events the owner himself causes on purpose: no mail when the actor is the owner. */
const OWNER_ACTIONS: AuditEvent[] = ['apikey-create', 'access-add']

/** Whether this entry should be mailed (before the flood limits). */
export function isAlert(entry: AuditEntry, ownerEmail: string): boolean {
  if (!(entry.event in ALERT_EVENTS)) return false
  if (OWNER_ACTIONS.includes(entry.event) && (entry.email ?? '').toLowerCase() === ownerEmail.toLowerCase()) return false
  return true
}

/** Plain text only. Subject names the event; the body gives time, shortened address and actor. */
export function alertMail(entry: AuditEntry, to: string, from: string): FeedbackMail {
  const what = ALERT_EVENTS[entry.event] ?? entry.event
  const lines = [
    `אירוע: ${what}`,
    `שעה: ${entry.at}`,
    entry.email ? `משתמש: ${entry.email}` : '',
    entry.target ? `מטרה: ${entry.target}` : '',
    entry.ip ? `כתובת (מקוצרת): ${entry.ip}` : '',
    '',
    'פרטים נוספים: הגדרות > אבטחה באפליקציה.',
  ].filter((l, i, all) => l || i === all.length - 2)
  return { from, to: [to], reply_to: to, subject: `SmartShift - התראת אבטחה: ${what}`, text: lines.join('\n') }
}

const SEND_TIMEOUT_MS = 4000

/** Mails the owner about this entry when it is an alert and the limits allow. Never throws. */
export async function alertOwner(env: Env, entry: AuditEntry, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    if (!isAlert(entry, env.ownerEmail)) return false
    const apiKey = (process.env.RESEND_API_KEY ?? '').trim()
    if (!apiKey) return false
    // One mail per event type per 15 minutes, and 20 a day in all. Over the limit: still logged, just not mailed.
    if (await overLimit(env, 'alertType', entry.event)) return false
    if (await overLimit(env, 'alertDay', 'all')) return false
    const to = (process.env.FEEDBACK_TO ?? '').trim() || FEEDBACK_TO_DEFAULT
    const from = (process.env.FEEDBACK_FROM ?? '').trim() || 'SmartShift <onboarding@resend.dev>'
    const timed: typeof fetch = (input, init) => fetcher(input, { ...init, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) })
    return await sendFeedback(apiKey, alertMail(entry, to, from), timed)
  } catch {
    console.error('security alert mail failed', entry.event)
    return false
  }
}

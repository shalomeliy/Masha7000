import { open, randomToken, seal } from './crypto.js'
import type { Env } from './env.js'
import { FEEDBACK_TO_DEFAULT, feedbackText, type FeedbackMail } from './feedback.js'
import { KEYS, kv } from './kv.js'

// "Settings requests": a manager asks for a change in the Settings screen. It is kept in one sealed list
// (newest first) and emailed to the app's maker, who answers each one with three marks the asker sees:
// received, approved or not approved, and moved to work (only after approval).

export const REQUESTS_MAX = 200
const KEEP_SECONDS = 365 * 24 * 3600

export interface SettingsRequest {
  id: string
  at: string
  email: string
  text: string
  received: boolean
  decision: 'approved' | 'rejected' | null
  inWork: boolean
}

export interface Marks {
  received?: boolean
  decision?: 'approved' | 'rejected' | null
  inWork?: boolean
}

/** The marks the owner may set, cut to the allowed values; null when it carries none. */
export function marksOf(v: unknown): Marks | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const m: Marks = {}
  if (typeof r.received === 'boolean') m.received = r.received
  if (r.decision === 'approved' || r.decision === 'rejected' || r.decision === null) m.decision = r.decision
  if (typeof r.inWork === 'boolean') m.inWork = r.inWork
  return Object.keys(m).length ? m : null
}

/** One request with the marks applied. A request that is not approved can never be "in work", and answering it counts as received. */
export function withMarks(r: SettingsRequest, m: Marks): SettingsRequest {
  const next = { ...r, ...m }
  if (m.decision !== undefined && m.decision !== null) next.received = true
  if (next.decision !== 'approved') next.inWork = false
  return next
}

export const newRequest = (email: string, text: string, now = new Date()): SettingsRequest => ({
  id: randomToken(9),
  at: now.toISOString(),
  email,
  text,
  received: false,
  decision: null,
  inWork: false,
})

export { feedbackText as requestText }

/** Plain text only, like every mail here. */
export function settingsRequestMail(r: SettingsRequest, to: string, from: string): FeedbackMail {
  return {
    from,
    to: [to],
    reply_to: r.email,
    subject: `SmartShift - בקשת הגדרות: ${r.text.split('\n')[0].slice(0, 60)}`,
    text: `${r.text}\n\n---\nנשלח מהאפליקציה על ידי ${r.email}\n${r.at}`,
  }
}

export const settingsMailTo = () => (process.env.FEEDBACK_TO ?? '').trim() || FEEDBACK_TO_DEFAULT

export async function readRequests(env: Env): Promise<SettingsRequest[]> {
  return (await open<SettingsRequest[]>(env.sessionKey, await kv.get(env, KEYS.settingsReqs))) ?? []
}

const save = async (env: Env, list: SettingsRequest[]) => kv.set(env, KEYS.settingsReqs, await seal(env.sessionKey, list.slice(0, REQUESTS_MAX)), KEEP_SECONDS)

export async function addRequest(env: Env, r: SettingsRequest) {
  await save(env, [r, ...(await readRequests(env))])
}

/** The updated request, or null when there is no such id. */
export async function markRequest(env: Env, id: string, m: Marks): Promise<SettingsRequest | null> {
  const list = await readRequests(env)
  const i = list.findIndex((r) => r.id === id)
  if (i < 0) return null
  list[i] = withMarks(list[i], m)
  await save(env, list)
  return list[i]
}

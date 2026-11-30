import { language, tx } from '../i18n'
import { realAssistantOn } from '../dev/realAssistant'
import { hasAiConsent } from './aiConsent'
import { currentNickname } from './nickname'
// Talking to /api/assistant. The conversation is kept here in the shape the Claude API wants
// (user and assistant turns in order, the assistant's blocks sent back unchanged), and is sent
// whole each turn: the server keeps nothing.

export interface ToolCall {
  id: string
  name: 'ask_user' | 'answer' | 'propose' | string
  input: Record<string, unknown>
}

type Block = Record<string, unknown>
export type Turn = { role: 'user'; content: string | Block[] } | { role: 'assistant'; content: Block[] }

export interface AssistantAnswer {
  content: Block[]
  call: ToolCall | null
  text: string
}

/** This month's spending on the assistant, counted by the server (api/_lib/budget.ts). */
export interface Budget {
  spentUsd: number
  limitUsd: number
  since: string | null
  mock?: boolean
}

const isBudget = (b: unknown): b is Budget =>
  !!b && typeof b === 'object' && typeof (b as Budget).spentUsd === 'number' && typeof (b as Budget).limitUsd === 'number'

/** The budget as the server sees it now, or null (not signed in as the owner, offline, not set up). */
export async function fetchBudget(): Promise<Budget | null> {
  try {
    const res = await fetch('/api/assistant', { credentials: 'same-origin' })
    if (!res.ok) return null
    const data = (await res.json()) as { budget?: unknown }
    return isBudget(data.budget) ? data.budget : null
  } catch {
    return null
  }
}

/** Claude took too long and the turn was stopped; Voice.tsx says this aloud, not only on screen. */
export class AssistantTimeoutError extends Error {}

/** A little over the server's own deadline (api/_lib/assistant.ts): if no answer by then, stop waiting. */
const CLIENT_WAIT_MS = 58_000

/** Asked Claude before the manager agreed to send to an outside AI (src/lib/aiConsent.ts). */
export class NoAiConsentError extends Error {}

const REASONS: Record<string, string> = {
  timeout: tx('Shali חשב על זה יותר מדי זמן ולא הספיק לענות. נסה שוב, אולי בבקשה קצרה יותר.'),
  'not-owner': tx('העוזר הקולי פתוח רק לחשבון של המנהל.'),
  'free-only': tx('את זה Shali עוד לא למד לעשות לבד, ובחשבון הזה הוא לא פונה ל-Claude. נסה לומר את זה אחרת, או לעשות את זה במסכים.'),
  'no-session': tx('החיבור במכשיר הזה נגמר. צריך להתחבר שוב.'),
  'mfa-required': tx('צריך להתחבר שוב עם הקוד מאפליקציית האימות.'),
  'no-key': tx('העוזר הקולי עוד לא מחובר. צריך להוסיף את מפתח Anthropic בהגדרות של Vercel.'),
  'no-credit': tx('נגמר התקציב של Anthropic לחודש הזה, אז העוזר לא יכול לענות. אפשר להוסיף קרדיט ב-console.anthropic.com. פקודות פשוטות עדיין עובדות בחינם.'),
  'over-budget': tx('הגעת לתקרת התקציב החודשית של העוזר, אז הוא לא פונה ל-Claude עד החודש הבא. פקודות פשוטות עדיין עובדות בחינם.'),
  'not-configured': tx('העוזר הקולי עובד רק באתר עצמו, לא בגרסה המקומית.'),
  'too-many': tx('יותר מדי בקשות בזמן קצר. נסה שוב בעוד כמה דקות.'),
  refused: tx('העוזר לא יכול לענות על זה. נסה לנסח אחרת.'),
}

/** The next user turn: plain words, or, after a tool call, its result followed by the words. */
export function userTurn(last: AssistantAnswer | null, said: string, result = 'המנהל ענה בהודעה הבאה.', isError = false): Turn {
  if (!last?.call) return { role: 'user', content: said }
  const blocks: Block[] = [{ type: 'tool_result', tool_use_id: last.call.id, content: result, ...(isError ? { is_error: true } : {}) }]
  if (said) blocks.push({ type: 'text', text: said })
  return { role: 'user', content: blocks }
}

/**
 * One turn. The server streams JSON lines: `{early}` (the spoken part, as soon as it is written:
 * `onEarly` gets it), then `{reply}` or `{reason}`.
 */
export async function askAssistant(
  messages: Turn[],
  context: unknown,
  onEarly?: (text: string) => void,
  onBudget?: (budget: Budget) => void,
): Promise<AssistantAnswer> {
  // Nothing goes to Claude before the manager agreed (Voice.tsx asks first; this is the safety net).
  if (!hasAiConsent()) throw new NoAiConsentError(tx('בלי האישור שלך Shali עושה רק את מה שהוא יודע לבד, בלי Claude.'))
  const wait = new AbortController()
  const timer = setTimeout(() => wait.abort(), CLIENT_WAIT_MS)
  try {
    return await readTurn(messages, context, wait.signal, onEarly, onBudget)
  } catch (e) {
    throw wait.signal.aborted && !(e instanceof AssistantTimeoutError) ? new AssistantTimeoutError(REASONS.timeout) : e
  } finally {
    clearTimeout(timer)
  }
}

async function readTurn(
  messages: Turn[],
  context: unknown,
  signal: AbortSignal,
  onEarly?: (text: string) => void,
  onBudget?: (budget: Budget) => void,
): Promise<AssistantAnswer> {
  let res: Response
  try {
    res = await fetch('/api/assistant', {
      method: 'POST',
      signal,
      credentials: 'same-origin',
      // Dev server only: the owner's switch for a real answer (src/dev/realAssistant.ts); else a stand-in.
      headers: { 'Content-Type': 'application/json', ...(import.meta.env.DEV && realAssistantOn() ? { 'X-Dev-Real-Assistant': '1' } : {}) },
      // The language the assistant speaks in: the app's (Settings).
      // and the manager's own name for it, if he picked one (src/lib/nickname.ts).
      body: JSON.stringify({ messages, context: { ...(context as object), replyLanguage: language().english, ...(currentNickname() ? { assistantName: currentNickname()!.name.trim() } : {}) } }),
    })
  } catch {
    throw new Error(tx('אין חיבור לאינטרנט.'))
  }
  if (res.status === 404) throw new Error(REASONS['not-configured'])
  const failed = (reason?: string) =>
    reason === 'timeout' ? new AssistantTimeoutError(REASONS.timeout) : new Error(REASONS[reason ?? ''] ?? tx('העוזר לא הצליח לענות. נסה שוב.'))
  if (!res.ok || !res.body || !(res.headers.get('content-type') ?? '').includes('ndjson')) {
    const data = (await res.json().catch(() => ({}))) as { reason?: string }
    throw failed(data.reason)
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
    if (value) buffer += value
    const lines = buffer.split('\n')
    buffer = done ? '' : lines.pop()!
    for (const line of lines.filter(Boolean)) {
      const msg = JSON.parse(line) as { early?: string; reply?: Partial<AssistantAnswer>; reason?: string; budget?: unknown }
      if (msg.early) onEarly?.(msg.early)
      if (isBudget(msg.budget)) onBudget?.(msg.budget)
      if (msg.reason) throw failed(msg.reason)
      if (msg.reply) return { content: msg.reply.content ?? [], call: msg.reply.call ?? null, text: msg.reply.text ?? '' }
    }
    if (done) throw failed()
  }
}

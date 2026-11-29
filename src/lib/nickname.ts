import type { AssistantNickname } from '../types/models'

// A personal name for the voice assistant (owner, 2026-11-29: "everyone picks a nickname for the
// assistant, records it, with the pronunciation he wants"). The product stays Shali; a manager who set a
// nickname sees it on the yellow button, hears Shali call itself by it, and can start a request with it
// ("משה, מי פנוי מחר?"). Kept per manager (by email) in the team's Drive (assistant_nicknames.json), so
// it follows him to every phone. Empty = Shali, as before.

export const PRODUCT_NAME = 'Shali'
// Up to 5 letters, so it fits on the yellow button (owner, 2026-11-29). A longer one saved before is not
// used (Shali instead) until he picks a shorter one.
export const NICKNAME_MAX = 5
// Letters (Hebrew or English), a space, a hyphen or an apostrophe ("ג'ו"). Nothing else, so the name
// sent to the server (api/_lib/assistant.ts nicknameNote, which checks the same, up to 5) cannot carry instructions.
const NICK_RE = /^[א-תa-zA-Z][א-תa-zA-Z '׳-]*$/

/** Why this nickname cannot be saved, or null. An empty one is fine: it means Shali. */
export function nicknameError(name: string): 'short' | 'long' | 'letters' | null {
  const n = name.trim()
  if (!n) return null
  if (n.length < 2) return 'short'
  if (n.length > NICKNAME_MAX) return 'long'
  if (!NICK_RE.test(n)) return 'letters'
  return null
}

/** This manager's entry, by email (the same email in any letter case). */
export const nicknameOf = (list: readonly AssistantNickname[], email: string | undefined): AssistantNickname | undefined => {
  const e = (email ?? '').trim().toLowerCase()
  return list.find((n) => n.email.trim().toLowerCase() === e && n.name.trim())
}

// The one in use on this phone now (App.tsx sets it from the Drive list), for plain code.
let current: AssistantNickname | null = null
export function applyNickname(n: AssistantNickname | undefined | null) {
  current = n && n.name.trim() && !nicknameError(n.name) ? n : null
}
export const currentNickname = () => current
/** What the assistant is called on screen: the nickname, else Shali. */
export const assistantName = (n: AssistantNickname | null = current) => n?.name.trim() || PRODUCT_NAME

const norm = (s: string) => s.trim().toLowerCase().replace(/[׳']/g, "'").replace(/\s+/g, ' ')
// The ways the product name is heard, Hebrew speech recognition included ("שעלי": owner's phone, 2026-11-28).
// Not "שלי" (mine), which starts real requests ("שלי יש מחר...").
const PRODUCT_HEARD = ['shali', 'shaly', 'שאלי', 'שעלי']

/** Every spelling that counts as calling the assistant: the nickname, how speech recognition wrote it when he said it, and Shali. */
export function callNames(n: AssistantNickname | null = current): string[] {
  const out = new Set(PRODUCT_HEARD.map(norm))
  if (n) for (const s of [n.name, ...(n.heard ?? [])]) if (s.trim()) out.add(norm(s))
  return [...out].filter(Boolean).sort((a, b) => b.length - a.length)
}

/**
 * A request that starts by calling the assistant by name ("משה, מי פנוי מחר"): `rest` is the request
 * without the name. `onlyName` when nothing came after it. Only at the start, never in the middle. When a
 * worker has the same first name, it counts only with a comma after it ("משה, ..."), so "משה חולה מחר"
 * stays about the worker.
 */
export function stripCall(text: string, workerFirstNames: readonly string[] = [], n: AssistantNickname | null = current): { called: boolean; rest: string; onlyName: boolean } {
  const t = text.trim()
  const lower = norm(t)
  const workers = new Set(workerFirstNames.map(norm))
  for (const name of callNames(n)) {
    if (!lower.startsWith(name)) continue
    const after = t.slice(name.length)
    // A whole word only: "משהו" does not start with the name "משה".
    if (after && !/^[\s,،.!?:;-]/.test(after)) continue
    const comma = /^\s*[,،]/.test(after)
    if (workers.has(name) && !comma && after.trim()) continue
    const rest = after.replace(/^[\s,،.!?:;-]+/, '').trim()
    return { called: true, rest, onlyName: !rest }
  }
  return { called: false, rest: t, onlyName: false }
}

/** Does a worker in the team have this as a first name? Then the settings warn about the comma. */
export const sharesWorkerName = (name: string, workerFirstNames: readonly string[]) => !!name.trim() && workerFirstNames.some((w) => norm(w) === norm(name))

// "מה השם שלך", "איך קוראים לך", "מי אתה": answered here, free.
const ASK_NAME = /^(?:מה\s+(?:ה)?שם\s+שלך|איך\s+קוראים\s+לך|מי\s+אתה|what(?:'s| is)\s+your\s+name|who\s+are\s+you)\s*[?.!]*$/i
export const asksName = (text: string) => ASK_NAME.test(text.trim())

/** The text with the nickname written the way the manager picked for the voice (only as a whole word). */
export function sayNickname(text: string, n: AssistantNickname | null = current): string {
  if (!n?.say?.trim() || norm(n.say) === norm(n.name)) return text
  const name = n.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(`(^|[^א-תa-zA-Z])${name}(?![א-תa-zA-Z])`, 'g'), (_, before: string) => before + n.say.trim())
}

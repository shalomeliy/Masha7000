import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Hammer, Loader2, MailCheck, Send, XCircle } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { DictationField } from '../../components/DictationField'
import { locale, tx } from '../../i18n'
import { REASONS } from './FeatureRequestSection'

// A manager asks for a change in Settings (api/_lib/routes/settings-requests.ts): it is emailed to the app's
// maker, who marks each request with three icons the asker sees: received, approved (green) or not (red),
// and moved to work. The maker's own screen lists every request, and tapping an icon sets it.

const MAX = 4000

interface Request {
  id: string
  at: string
  email?: string
  text: string
  received: boolean
  decision: 'approved' | 'rejected' | null
  inWork: boolean
}

const reason = (res: Response, data: { reason?: string }) => REASONS[data.reason ?? ''] ?? (res.status === 404 ? REASONS['not-configured'] : tx('הפעולה לא הצליחה. נסה שוב.'))

function Mark({ icon: Icon, on, tone, label, onClick }: { icon: LucideIcon; on: boolean; tone: string; label: string; onClick?: () => void }) {
  const cls = `flex size-9 items-center justify-center rounded-lg ${on ? tone : 'text-slate-600'}`
  return onClick ? (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={on} className={`${cls} bg-slate-800`}>
      <Icon size={20} aria-hidden />
    </button>
  ) : (
    <span role="img" aria-label={label} title={label} className={cls}>
      <Icon size={20} aria-hidden />
    </span>
  )
}

function Marks({ r, onChange }: { r: Request; onChange?: (marks: Partial<Pick<Request, 'received' | 'decision' | 'inWork'>>) => void }) {
  // The owner's tap on the decision goes round: waiting -> approved -> not approved -> waiting.
  const next = r.decision === null ? 'approved' : r.decision === 'approved' ? 'rejected' : null
  const decided = r.decision === 'rejected' ? XCircle : CheckCircle2
  const decisionLabel = r.decision === 'approved' ? tx('אושרה') : r.decision === 'rejected' ? tx('לא אושרה') : tx('ממתינה להחלטה')
  const work = r.inWork ? tx('עברה לעבודה') : tx('עוד לא בעבודה')
  return (
    <div className="flex items-center gap-1">
      <Mark icon={MailCheck} on={r.received} tone="text-sky-300" label={r.received ? tx('התקבלה') : tx('עוד לא נקראה')} onClick={onChange && (() => onChange({ received: !r.received }))} />
      <Mark icon={decided} on={r.decision !== null} tone={r.decision === 'rejected' ? 'text-red-400' : 'text-emerald-400'} label={decisionLabel} onClick={onChange && (() => onChange({ decision: next }))} />
      {(r.decision === 'approved' || !onChange) && (
        <Mark icon={Hammer} on={r.inWork} tone="text-amber-300" label={work} onClick={onChange && r.decision === 'approved' ? () => onChange({ inWork: !r.inWork }) : undefined} />
      )}
    </div>
  )
}

export function SettingsRequestSection() {
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<Request[] | null>(null)
  const [owner, setOwner] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/settings-requests', { credentials: 'same-origin' })
      const data = (await res.json().catch(() => ({}))) as { items?: Request[]; owner?: boolean; reason?: string }
      if (!res.ok) return setError(reason(res, data))
      setItems(data.items ?? [])
      setOwner(data.owner === true)
    } catch {
      setError(tx('אין חיבור לאינטרנט.'))
    }
  }, [])
  useEffect(() => void load(), [load])

  const post = async (body: object) => {
    const res = await fetch('/api/settings-requests', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = (await res.json().catch(() => ({}))) as { item?: Request; reason?: string }
    return res.ok ? data.item : (setError(reason(res, data)), undefined)
  }

  const send = async () => {
    setError(null)
    setState('sending')
    try {
      const item = await post({ text: text.trim() })
      if (item) {
        setItems((l) => [item, ...(l ?? [])])
        setText('')
        setState('sent')
        return
      }
    } catch {
      setError(tx('אין חיבור לאינטרנט.'))
    }
    setState('idle')
  }

  const mark = async (id: string, marks: object) => {
    setError(null)
    try {
      const item = await post({ id, ...marks })
      if (item) setItems((l) => (l ?? []).map((r) => (r.id === id ? { ...item, email: r.email } : r)))
    } catch {
      setError(tx('אין חיבור לאינטרנט.'))
    }
  }

  const empty = !text.trim()
  const tooLong = text.length > MAX
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-bold">{tx('בקשת הגדרות')}</h1>
      <p className="text-sm text-slate-400">{tx('כתוב או הכתב איזו הגדרה חסרה או מפריעה לך במסך ההגדרות. הבקשה נשלחת במייל לבדיקה, ופה רואים מה קרה איתה.')}</p>
      {state === 'sent' && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-700 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          <CheckCircle2 size={18} aria-hidden className="shrink-0" />
          {tx('הבקשה נשלחה. תודה!')}
        </p>
      )}
      <DictationField
        label={tx('הבקשה שלך')}
        value={text}
        onChange={(v) => {
          setText(v)
          if (state === 'sent') setState('idle')
        }}
        placeholder={tx('למשל: להוסיף הגדרה לשעת סיום ברירת מחדל')}
      />
      {tooLong && <p className="text-sm text-amber-300">{tx('הבקשה ארוכה מדי ({length} מתוך {MAX} תווים).', { length: text.length, MAX })}</p>}
      <button
        type="button"
        onClick={send}
        disabled={empty || tooLong || state === 'sending'}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 font-semibold text-slate-950 disabled:opacity-50"
      >
        {state === 'sending' ? <Loader2 size={18} aria-hidden className="animate-spin" /> : <Send size={18} aria-hidden />}
        {state === 'sending' ? tx('שולח...') : tx('שליחה')}
      </button>
      {error && (
        <p role="alert" className="text-sm text-amber-300">
          {error}
        </p>
      )}

      <h2 className="pt-2 text-lg font-bold">{owner ? tx('כל הבקשות') : tx('הבקשות שלך')}</h2>
      {items === null ? (
        !error && <Loader2 size={18} aria-hidden className="animate-spin text-slate-400" />
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">{tx('עוד אין בקשות.')}</p>
      ) : (
        <ul className="divide-y divide-slate-800 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          {items.map((r) => (
            <li key={r.id} className="space-y-2 px-4 py-3">
              <p className="whitespace-pre-wrap break-words">{r.text}</p>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs text-slate-400">
                  {new Date(r.at).toLocaleDateString(locale())}
                  {r.email && ` · ${r.email}`}
                </span>
                <Marks r={r} onChange={owner ? (m) => void mark(r.id, m) : undefined} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

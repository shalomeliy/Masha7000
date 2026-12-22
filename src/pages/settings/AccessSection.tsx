import { tx } from '../../i18n'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Mic, RotateCcw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { inputClass } from '../../components/Sheet'
import { addAccess, disconnectDrive, listAccess, removeAccess, setAssistant, setAssistantClaude, setRole } from '../../lib/google/owner'
import type { AccessList } from '../../lib/google/owner'
import { resetMfaOf } from '../../lib/google/mfa'
import { useAuth } from '../../store/auth'
import { isRootTeam } from '../../lib/google/auth'
import { CustomersSection } from './CustomersSection'
import { TeamAccessSection } from './TeamAccessSection'

// Owner only: who may sign in (they all see and edit the owner's data), and disconnecting the Drive.
// A customer team's owner sees his own team's list instead (TeamAccessSection); the app owner also
// sees new customers' requests and the approved customers (CustomersSection).

export function AccessSection() {
  const root = useAuth((a) => isRootTeam(a.who))
  return root ? <RootAccessSection /> : <TeamAccessSection />
}

function RootAccessSection() {
  const qc = useQueryClient()
  const access = useQuery({ queryKey: ['access'], queryFn: listAccess })
  const [email, setEmail] = useState('')
  const [newAdmin, setNewAdmin] = useState(false)
  // Only the owner sets roles, the voice assistant and the Drive link; another admin adds regular managers and removes them.
  const owner = useAuth((a) => a.who?.isOwner === true)
  const [confirm, setConfirm] = useState<string | null>(null) // email awaiting a second tap, 'reset:<email>', or 'disconnect'
  const [resetDone, setResetDone] = useState<string | null>(null)
  const change = useMutation({
    mutationFn: ({ action, email }: { action: 'add' | 'remove'; email: string }) =>
      action === 'add' ? addAccess(email, owner && newAdmin) : removeAccess(email),
    onSuccess: (list: AccessList, { action }) => {
      qc.setQueryData(['access'], list)
      setConfirm(null)
      if (action === 'add') {
        setEmail('')
        setNewAdmin(false)
      }
    },
  })
  const role = useMutation({
    mutationFn: ({ email, admin }: { email: string; admin: boolean }) => setRole(email, admin),
    onSuccess: (list: AccessList) => qc.setQueryData(['access'], list),
  })
  // Shali per manager: free commands only, or (the owner's choice per manager, 2026-11-23) with Claude too,
  // from the owner's monthly budget.
  const voice = useMutation({
    mutationFn: ({ email, on }: { email: string; on: boolean }) => setAssistant(email, on),
    onSuccess: (list: AccessList) => qc.setQueryData(['access'], list),
  })
  const claude = useMutation({
    mutationFn: ({ email, on }: { email: string; on: boolean }) => setAssistantClaude(email, on),
    onSuccess: (list: AccessList) => qc.setQueryData(['access'], list),
  })
  const reset = useMutation({
    mutationFn: resetMfaOf,
    onSuccess: (_r, email) => {
      setConfirm(null)
      setResetDone(email)
    },
  })
  const disconnect = useMutation({
    mutationFn: disconnectDrive,
    onSuccess: () => useAuth.setState({ status: 'ownerDisconnected' }),
  })

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">{tx('מי יכול להיכנס')}</h2>
      <p className="text-sm text-slate-400">
        {tx('כל מייל ברשימה נכנס עם חשבון הגוגל שלו ורואה ועורך את אותם נתונים, מהדרייב שלך. מי שנמחק מהרשימה מנותק מיד מכל המכשירים, וגישה שכבר קיבל נגמרת תוך שעה לכל היותר.')}
      </p>

      {access.isPending ? (
        <p className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={18} aria-hidden />
          {tx('טוען...')}
        </p>
      ) : access.isError ? (
        <p role="alert" className="text-sm text-red-400">
          {(access.error as Error).message}
        </p>
      ) : (
        <ul className="divide-y divide-slate-800 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          <li className="flex min-h-12 items-center px-4 text-sm">
            <span className="flex-1 truncate" dir="ltr">
              {access.data.owner}
            </span>
            <span className="text-slate-400">{tx('אתה (המנהל)')}</span>
          </li>
          {access.data.emails.map((e) => (
            <li key={e} className="flex min-h-12 flex-wrap items-center gap-2 px-4 py-1 text-sm">
              <span className="min-w-0 flex-1 truncate" dir="ltr">
                {e}
              </span>
              {(() => {
                const admin = access.data.admins ? access.data.admins.includes(e) : true
                const label = admin ? tx('אדמין') : tx('מנהל רגיל')
                return owner ? (
                  <button
                    type="button"
                    aria-pressed={admin}
                    aria-label={admin ? tx('אדמין: לחץ כדי להפוך למנהל רגיל') : tx('מנהל רגיל: לחץ כדי להפוך לאדמין')}
                    disabled={role.isPending}
                    onClick={() => role.mutate({ email: e, admin: !admin })}
                    className={`flex min-h-11 items-center gap-1 rounded-lg px-3 ${admin ? 'bg-sky-400/20 text-sky-200' : 'text-slate-400'}`}
                  >
                    <ShieldCheck size={16} aria-hidden />
                    {label}
                  </button>
                ) : (
                  <span className="text-slate-400">{label}</span>
                )
              })()}
              {owner && (() => {
                const on = access.data.assistant?.includes(e) === true
                return (
                  <button
                    type="button"
                    aria-pressed={on}
                    disabled={voice.isPending}
                    onClick={() => voice.mutate({ email: e, on: !on })}
                    className={`flex min-h-11 items-center gap-1 rounded-lg px-3 ${on ? 'bg-amber-400/20 text-amber-200' : 'text-slate-400'}`}
                  >
                    <Mic size={16} aria-hidden />
                    {tx('עוזר קולי')}
                  </button>
                )
              })()}
              {owner && access.data.assistant?.includes(e) === true &&
                (() => {
                  const on = access.data.claude?.includes(e) === true
                  return (
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={claude.isPending}
                      onClick={() => claude.mutate({ email: e, on: !on })}
                      className={`flex min-h-11 items-center gap-1 rounded-lg px-3 ${on ? 'bg-amber-400/20 text-amber-200' : 'text-slate-400'}`}
                    >
                      <Sparkles size={16} aria-hidden />
                      {tx('גם Claude')}
                    </button>
                  )
                })()}
              {(owner || access.data.admins?.includes(e) === false) && (
              <button
                type="button"
                disabled={reset.isPending}
                onClick={() => (confirm === `reset:${e}` ? reset.mutate(e) : setConfirm(`reset:${e}`))}
                className={`flex min-h-11 items-center gap-1 rounded-lg px-3 ${confirm === `reset:${e}` ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400'}`}
              >
                <RotateCcw size={16} aria-hidden />
                {confirm === `reset:${e}` ? tx('לאפס? לחץ שוב') : resetDone === e ? tx('אופס') : tx('איפוס אימות')}
              </button>
              )}
              {(owner || access.data.admins?.includes(e) === false) && (
              <button
                type="button"
                disabled={change.isPending}
                onClick={() => (confirm === e ? change.mutate({ action: 'remove', email: e }) : setConfirm(e))}
                className={`flex min-h-11 items-center gap-1 rounded-lg px-3 ${confirm === e ? 'bg-red-500/20 text-red-300' : 'text-slate-400'}`}
              >
                <Trash2 size={16} aria-hidden />
                {confirm === e ? tx('למחוק? לחץ שוב') : tx('מחיקה')}
              </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex gap-2"
        onSubmit={(ev) => {
          ev.preventDefault()
          if (email.trim()) change.mutate({ action: 'add', email })
        }}
      >
        <input
          type="email"
          dir="ltr"
          inputMode="email"
          autoComplete="off"
          placeholder="name@gmail.com"
          aria-label={tx('מייל להוספה')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={`${inputClass} flex-1`}
        />
        <button type="submit" disabled={change.isPending || !email.trim()} className="min-h-11 rounded-xl bg-sky-500 px-4 font-semibold text-slate-950 disabled:opacity-50">
          {tx('הוספה')}
        </button>
      </form>
      {owner && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={newAdmin} onChange={(e) => setNewAdmin(e.target.checked)} className="size-5" />
          {tx('להוסיף כאדמין (רואה את כל ההגדרות)')}
        </label>
      )}
      <p className="text-xs text-slate-500">{tx('אדמין רואה את כל ההגדרות. מנהל רגיל רואה רק את מה שצריך לעבודה היומית: רשימות, עובדים, רכבים ודוח יומי, בלי גישה, מפתחות וגיבוי.')}</p>
      <p className="text-xs text-slate-500">{tx('עוזר קולי: מי שמסומן בצהוב יכול לדבר עם Shali, רק במה שהוא כבר למד לעשות בחינם. "גם Claude": ה-Shali שלו פונה גם ל-Claude, מהתקציב החודשי שלך.')}</p>
      <p className="text-xs text-slate-500">{tx('איפוס אימות: למי שאיבד את הטלפון. הוא ינותק מכל המכשירים, ובכניסה הבאה יגדיר את אפליקציית האימות מחדש.')}</p>
      {reset.isError && (
        <p role="alert" className="text-sm text-red-400">
          {(reset.error as Error).message}
        </p>
      )}
      {role.isError && (
        <p role="alert" className="text-sm text-red-400">
          {(role.error as Error).message}
        </p>
      )}
      {voice.isError && (
        <p role="alert" className="text-sm text-red-400">
          {(voice.error as Error).message}
        </p>
      )}
      {change.isError && (
        <p role="alert" className="text-sm text-red-400">
          {(change.error as Error).message}
        </p>
      )}

      {owner && (
      <div className="space-y-2 pt-2">
        <button
          type="button"
          disabled={disconnect.isPending}
          onClick={() => (confirm === 'disconnect' ? disconnect.mutate() : setConfirm('disconnect'))}
          className={`w-full rounded-xl border py-3 ${confirm === 'disconnect' ? 'border-red-500 bg-red-500/20 text-red-200' : 'border-slate-700 text-slate-300'}`}
        >
          {confirm === 'disconnect' ? tx('לנתק לכולם? לחץ שוב') : tx('ניתוק הדרייב')}
        </button>
        <p className="text-xs text-slate-500">{tx('מנתק את הגישה של האפליקציה לדרייב שלך, לכל המשתמשים, עד שתתחבר מחדש. הנתונים עצמם לא נמחקים.')}</p>
        {disconnect.isError && (
          <p role="alert" className="text-sm text-red-400">
            {(disconnect.error as Error).message}
          </p>
        )}
      </div>
      )}
      {owner && <CustomersSection />}
    </div>
  )
}

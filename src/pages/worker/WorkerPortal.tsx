import { useCallback, useEffect, useState } from 'react'
import { CalendarPlus, CheckCircle2, Copy, Loader2, LogOut, RefreshCw } from 'lucide-react'
import { tx } from '../../i18n'
import { inputClass } from '../../components/Sheet'
import { dayName, showDate } from '../../lib/shifts'
import { lodgingText } from '../../lib/lodging'
import { feedUrl, googleAddUrl, webcalUrl } from '../../lib/workerCalendar'
import { MyConstraints } from './MyConstraints'
import { claimName, leave, markSeen, PortalError, readMe, readNames, subscribeToken, type PortalMe, type PortalShift, type PortalWorker } from '../../lib/workerPortal'

// The worker's own page (docs/plans/worker-screens-PLAN.md, stage 1): press your name once, see your shifts for the next
// 14 days, mark "ראיתי", and add them to the phone's calendar. The first phone to press a name holds it; another phone
// waits for the manager. No sign-in, and nothing here changes the schedule.

type View = { kind: 'loading' } | { kind: 'pick'; workers: PortalWorker[] } | { kind: 'pending'; name: string } | { kind: 'home'; me: Extract<PortalMe, { status: 'in' }> } | { kind: 'error'; message: string }

export function WorkerPortal({ code }: { code: string }) {
  const [view, setView] = useState<View>({ kind: 'loading' })

  const load = useCallback(async () => {
    try {
      const me = await readMe()
      setView(me.status === 'in' ? { kind: 'home', me } : { kind: 'pending', name: me.firstName })
    } catch (e) {
      if (!(e instanceof PortalError) || e.status !== 401) return setView({ kind: 'error', message: (e as Error).message })
      try {
        setView({ kind: 'pick', workers: (await readNames(code)).workers })
      } catch (err) {
        setView({ kind: 'error', message: (err as Error).message })
      }
    }
  }, [code])

  useEffect(() => {
    document.title = tx('המשמרות שלי')
    void load()
  }, [load])

  if (view.kind === 'loading')
    return (
      <main className="flex min-h-full items-center justify-center gap-2 text-slate-400">
        <Loader2 className="animate-spin" size={20} aria-hidden />
        {tx('טוען...')}
      </main>
    )
  if (view.kind === 'error')
    return (
      <main className="mx-auto flex min-h-full max-w-md items-center justify-center px-6 text-center">
        <p role="alert" className="text-slate-300">{view.message}</p>
      </main>
    )
  if (view.kind === 'pick') return <Pick code={code} workers={view.workers} onDone={load} />
  if (view.kind === 'pending') return <Pending name={view.name} onRetry={load} />
  return <Home me={view.me} onChange={load} />
}

function Pick({ code, workers, onDone }: { code: string; workers: PortalWorker[]; onDone: () => Promise<void> }) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shown = workers.filter((w) => w.name.includes(query.trim()))
  const pick = async (w: PortalWorker) => {
    setError(null)
    setBusy(w.id)
    try {
      await claimName(code, w.id)
      await onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 pb-16 pt-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{tx('המשמרות שלי')}</h1>
        <p className="text-sm text-slate-400">{tx('לוחצים על השם שלך כדי לראות את המשמרות שלך.')}</p>
      </header>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('חיפוש')} aria-label={tx('חיפוש')} className={inputClass} />
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <ul className="space-y-2">
        {shown.map((w) => (
          <li key={w.id}>
            <button type="button" disabled={busy !== null} onClick={() => pick(w)} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-slate-700 px-4 text-start font-medium text-slate-100 active:bg-slate-800 disabled:opacity-50">
              {w.name}
              {busy === w.id && <Loader2 className="animate-spin" size={18} aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}

function Pending({ name, onRetry }: { name: string; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-3 px-6 py-8 text-center">
      <h1 className="text-2xl font-bold">{tx('ממתין לאישור המנהל')}</h1>
      <p className="text-slate-300">{tx('ביקשת להיכנס בשם {name} ממכשיר חדש. המנהל צריך לאשר. אחרי שאישר, לחץ "בדיקה מחדש".', { name })}</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await onRetry()
          setBusy(false)
        }}
        className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sky-600 font-semibold text-white disabled:opacity-60"
      >
        <RefreshCw size={18} aria-hidden />
        {tx('בדיקה מחדש')}
      </button>
    </main>
  )
}

function Home({ me, onChange }: { me: Extract<PortalMe, { status: 'in' }>; onChange: () => Promise<void> }) {
  const [feed, setFeed] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [tab, setTab] = useState<'shifts' | 'cons'>('shifts')

  const addToCalendar = async () => {
    setError(null)
    try {
      setFeed((await subscribeToken()).token)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(feedUrl(feed!))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const leaveName = async () => {
    try {
      await leave()
    } finally {
      await onChange()
    }
  }

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 pb-16 pt-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{tx('שלום {name}', { name: me.firstName })}</h1>
        <p className="text-sm text-slate-400">{tx('המשמרות שלך ב-14 הימים הקרובים')}</p>
      </header>

      <div role="tablist" className="flex gap-2">
        {([['shifts', tx('המשמרות שלי')], ['cons', tx('האילוצים שלי')]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`min-h-11 flex-1 rounded-xl border text-sm font-medium ${tab === id ? 'border-sky-400 bg-sky-500/15 text-sky-200' : 'border-slate-700 text-slate-300'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'cons' && <MyConstraints />}

      {tab === 'shifts' && (feed ? (
        <section className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900 p-3">
          <p className="flex items-center gap-2 text-sm text-slate-300">
            <CheckCircle2 size={18} className="text-emerald-400" aria-hidden />
            {tx('בוחרים איפה להוסיף את המשמרות שלך. אחרי זה הן מתעדכנות ביומן לבד, בלי לעשות כלום.')}
          </p>
          <a href={googleAddUrl(feed)} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sky-600 font-semibold text-white">
            <CalendarPlus size={20} aria-hidden />
            {tx('הוספה ליומן גוגל')}
          </a>
          <a href={webcalUrl(feed)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-700 text-slate-200">
            <CalendarPlus size={20} aria-hidden />
            {tx('הוספה ליומן של הטלפון (אייפון ואחרים)')}
          </a>
          <button type="button" onClick={copy} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 text-sm text-slate-300">
            <Copy size={18} aria-hidden />
            {copied ? tx('הועתק') : tx('העתקת כתובת היומן')}
          </button>
          <p className="text-xs text-slate-400">{tx('הכתובת אישית. אל תשלח אותה לאף אחד, כי מי שיש לו אותה רואה את המשמרות שלך.')}</p>
        </section>
      ) : (
        <button type="button" onClick={addToCalendar} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-sky-500/50 font-medium text-sky-300">
          <CalendarPlus size={20} aria-hidden />
          {tx('הוספה ליומן')}
        </button>
      ))}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

      {tab === 'shifts' && (me.shifts.length === 0 ? (
        <p className="rounded-2xl border border-slate-800 p-4 text-center text-slate-400">{tx('אין לך משמרות ב-14 הימים הקרובים.')}</p>
      ) : (
        <ul className="space-y-3">
          {me.shifts.map((s) => (
            <ShiftCard key={`${s.id}:${s.stamp}`} shift={s} onChange={onChange} />
          ))}
        </ul>
      ))}

      <button type="button" onClick={leaveName} className="flex min-h-11 w-full items-center justify-center gap-2 text-sm text-slate-400">
        <LogOut size={16} aria-hidden />
        {tx('לא אני, החלפת שם')}
      </button>
    </main>
  )
}

function ShiftCard({ shift: s, onChange }: { shift: PortalShift; onChange: () => Promise<void> }) {
  const [seen, setSeen] = useState(s.seen)
  const [error, setError] = useState<string | null>(null)
  const press = async () => {
    setError(null)
    try {
      await markSeen(s.id, s.stamp)
      setSeen(true)
    } catch (e) {
      setError((e as Error).message)
      if (e instanceof PortalError && e.reason === 'changed') await onChange()
    }
  }
  return (
    <li className={`space-y-1 rounded-2xl border bg-slate-900 p-4 ${s.updated ? 'border-amber-500/60' : 'border-slate-800'}`}>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-slate-100">{tx('יום {weekday} {v2}', { weekday: dayName(s.date), v2: showDate(s.date) })}</span>
        {s.kind && <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">{s.kind}</span>}
        {s.updated && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">{tx('עודכן מאז שראית')}</span>}
      </p>
      <p className="text-sm text-slate-300" dir="ltr" style={{ textAlign: 'start' }}>
        {s.startTime && s.endTime ? `${s.startTime}-${s.endTime}` : tx('כל היום')}
      </p>
      {s.endDate !== s.date && s.endTime && <p className="text-xs text-slate-400">{tx('עד יום {weekday} {endTime}', { weekday: dayName(s.endDate), endTime: s.endTime })}</p>}
      {s.location && <p className="font-semibold">{s.location}</p>}
      {s.job && <p className="whitespace-pre-line text-sm text-slate-300">{s.job}</p>}
      {s.next && <p className="text-sm text-violet-300">{tx('אחרי הלילה: {v}', { v: [s.next.location, s.next.job].filter(Boolean).join(' · ') })}</p>}
      {s.lodging && <p className={`text-sm ${s.lodging.approved ? 'text-violet-300' : 'text-amber-300'}`}>{tx('לינה: {v}', { v: lodgingText({ lodging: s.lodging }) })}</p>}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      <button
        type="button"
        disabled={seen}
        onClick={press}
        className={`mt-1 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border text-sm font-medium ${seen ? 'border-emerald-500/40 text-emerald-300' : 'border-slate-600 text-slate-200 active:bg-slate-800'}`}
      >
        {seen && <CheckCircle2 size={16} aria-hidden />}
        {seen ? tx('ראית את המשמרת') : tx('ראיתי')}
      </button>
    </li>
  )
}

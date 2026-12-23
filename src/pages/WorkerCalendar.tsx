import { useEffect, useState } from 'react'
import { CalendarPlus, CheckCircle2, Copy, Loader2 } from 'lucide-react'
import { tx } from '../i18n'
import { Field, inputClass } from '../components/Sheet'
import { isIsraeliMobile } from '../lib/catalog'
import { savedPhone, savePhone } from '../lib/constraintForm'
import { feedUrl, googleAddUrl, joinCalendar, readCalendarLink, webcalUrl } from '../lib/workerCalendar'

// The page a worker opens from the WhatsApp link: the mobile number picks the worker, then the shifts
// are added to the phone's calendar by address and stay up to date by themselves. No sign-in.

export function WorkerCalendar({ code }: { code: string }) {
  const [open, setOpen] = useState<boolean | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [phone, setPhone] = useState(savedPhone)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ name: string; token: string } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    document.title = tx('המשמרות שלי ביומן')
    readCalendarLink(code).then(
      () => setOpen(true),
      (e: Error) => setLoadError(e.message),
    )
  }, [code])

  const send = async () => {
    if (!isIsraeliMobile(phone)) {
      setError(tx('הטלפון הנייד לא תקין. צריך 10 ספרות שמתחילות ב-05, למשל 050-1234567'))
      return
    }
    setError(null)
    setBusy(true)
    try {
      const r = await joinCalendar(code, phone)
      savePhone(phone)
      setDone({ name: r.firstName, token: r.token })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(feedUrl(done!.token))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  if (loadError)
    return (
      <main className="mx-auto flex min-h-full max-w-md items-center justify-center px-6 text-center">
        <p role="alert" className="text-slate-300">{loadError}</p>
      </main>
    )
  if (!open)
    return (
      <main className="flex min-h-full items-center justify-center gap-2 text-slate-400">
        <Loader2 className="animate-spin" size={20} aria-hidden />
        {tx('טוען...')}
      </main>
    )

  if (done)
    return (
      <main className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-3 px-6 py-8 text-center">
        <CheckCircle2 size={48} className="mx-auto text-emerald-400" aria-hidden />
        <h1 className="text-2xl font-bold">{tx('תודה, {trim}!', { trim: done.name })}</h1>
        <p className="text-slate-300">{tx('בוחרים איפה להוסיף את המשמרות שלך. אחרי זה הן מתעדכנות ביומן לבד, בלי לעשות כלום.')}</p>
        <a href={googleAddUrl(done.token)} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sky-600 font-semibold text-white">
          <CalendarPlus size={20} aria-hidden />
          {tx('הוספה ליומן גוגל')}
        </a>
        <a href={webcalUrl(done.token)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-700 text-slate-200">
          <CalendarPlus size={20} aria-hidden />
          {tx('הוספה ליומן של הטלפון (אייפון ואחרים)')}
        </a>
        <button type="button" onClick={copy} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-700 text-sm text-slate-300">
          <Copy size={18} aria-hidden />
          {copied ? tx('הועתק') : tx('העתקת כתובת היומן')}
        </button>
        <p className="text-xs text-slate-400">{tx('הכתובת אישית. אל תשלח אותה לאף אחד, כי מי שיש לו אותה רואה את המשמרות שלך.')}</p>
      </main>
    )

  return (
    <main className="mx-auto max-w-md space-y-5 px-4 pb-16 pt-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{tx('המשמרות שלי ביומן')}</h1>
        <p className="text-sm text-slate-400">{tx('מקלידים את הנייד, ובלחיצה אחת המשמרות שלך נכנסות ליומן בטלפון. כל שינוי בסידור מגיע ליומן לבד.')}</p>
      </header>
      <Field label={tx('הטלפון הנייד שלך (חובה)')} hint={tx('אותו מספר שיש למנהל. לפיו הוא יודע שזה אתה.')}>
        <input type="tel" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={`${inputClass} text-right`} />
      </Field>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="button" disabled={busy} onClick={send} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 font-semibold text-white disabled:opacity-50">
        {busy && <Loader2 className="animate-spin" size={18} aria-hidden />}
        {tx('המשך')}
      </button>
    </main>
  )
}

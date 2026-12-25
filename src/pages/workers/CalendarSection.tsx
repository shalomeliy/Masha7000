import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, Copy, Loader2, MessageCircle, Share2 } from 'lucide-react'
import { Sheet } from '../../components/Sheet'
import { whatsappLink } from '../../lib/report'
import { calendarLinkUrl, calendarMessage, closeCalendarLink, openCalendarLink, openPortal, renewCalendarLink } from '../../lib/workerCalendar'
import { decideDevice, listDevices, portalMessage, portalUrl } from '../../lib/workerPortal'
import { tx } from '../../i18n'

// The manager's side of the workers' calendar link: the link to send to the group. The workers' calendars
// are built on the server from the Drive, so nothing here changes the schedule. Works only with the server.

/** The button that opens the link sheet. */
export function CalendarLinkButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-hint="workerCalendar"
        className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-sky-500/50 px-3 text-start text-sm text-sky-300"
      >
        <CalendarPlus size={16} aria-hidden className="shrink-0" />
        {tx('יומן לעובדים: שליחת קישור בוואטסאפ')}
      </button>
      <CalendarSheet open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function CalendarSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [copied, setCopied] = useState(false)
  const [confirmNew, setConfirmNew] = useState(false)
  const [confirmPortal, setConfirmPortal] = useState(false)

  // Opening the sheet opens the link (or keeps it open, with the addresses already given out).
  const link = useQuery({ queryKey: ['calendarLink'], queryFn: openCalendarLink, enabled: open, staleTime: Infinity, gcTime: 0 })
  const change = useMutation({
    mutationFn: async (renew: boolean): Promise<unknown> => (renew ? renewCalendarLink() : closeCalendarLink()),
    onSuccess: () => {
      setConfirmNew(false)
      setCopied(false)
      void qc.invalidateQueries({ queryKey: ['calendarLink'] })
    },
  })
  const turnOn = useMutation({
    mutationFn: openPortal,
    onSuccess: () => {
      setConfirmPortal(false)
      void qc.invalidateQueries({ queryKey: ['calendarLink'] })
    },
  })
  const closed = change.isSuccess && change.variables === false
  const portal = link.data?.portal === true && !closed
  const url = link.data && !closed ? (portal ? portalUrl(link.data.code) : calendarLinkUrl(link.data.code)) : null
  const text = url ? (portal ? portalMessage(url) : calendarMessage(url)) : ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const done = () => {
    change.reset()
    setConfirmNew(false)
    onClose()
  }

  return (
    <Sheet open={open} title={tx('יומן לעובדים')} onClose={done}>
      <p className="text-sm text-slate-300">
        {tx('שולחים את הקישור לקבוצה. כל עובד לוחץ על השם שלו ומוסיף ליומן בטלפון את המשמרות שלו: מקום, תיאור העבודה ושעות. כל מי שמקבל את הקישור רואה את רשימת השמות ויכול לבחור כל אחד, אז שולחים אותו רק לקבוצת העובדים. שינוי בסידור מגיע ליומן שלו לבד, בדרך כלל תוך כמה שעות.')}
      </p>
      {closed ? (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{tx('הקישור סגור, והיומנים שהעובדים הוסיפו הפסיקו להתעדכן.')}</p>
      ) : link.isError ? (
        <p role="alert" className="text-sm text-red-300">{(link.error as Error).message}</p>
      ) : !url ? (
        <p className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={18} aria-hidden />
          {tx('מכין את הקישור...')}
        </p>
      ) : (
        <>
          <pre className="whitespace-pre-wrap break-all rounded-xl border border-slate-800 bg-slate-950 p-3 font-sans text-sm text-slate-200">{text}</pre>
          <a {...whatsappLink(text)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 font-semibold text-slate-950">
            <MessageCircle size={20} aria-hidden />
            {tx('שליחה בוואטסאפ')}
          </a>
          <div className="flex gap-2">
            {'share' in navigator && (
              <button type="button" onClick={() => navigator.share({ text }).catch(() => {})} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 text-sm text-slate-200">
                <Share2 size={18} aria-hidden />
                {tx('שיתוף')}
              </button>
            )}
            <button type="button" onClick={copy} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 text-sm text-slate-200">
              <Copy size={18} aria-hidden />
              {copied ? tx('הועתק') : tx('העתקה')}
            </button>
          </div>
        </>
      )}

      {url && (portal ? <PortalDevices /> : confirmPortal ? (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <p>{tx('פתיחת הפורטל מחליפה את הקישור הישן: כל עובד לוחץ על השם שלו, והמכשיר הראשון שנכנס בשם הזה נועל אותו. מכשיר נוסף ממתין לאישור שלך. כל הכתובות של היומן שניתנו עד עכשיו יפסיקו לעבוד, והעובדים יקבלו כתובת חדשה מתוך הפורטל. הקישור נשאר אותו קישור.')}</p>
          <div className="flex gap-2">
            <button type="button" disabled={turnOn.isPending} onClick={() => turnOn.mutate()} className="min-h-11 flex-1 rounded-xl bg-amber-400 font-semibold text-slate-950 disabled:opacity-50">
              {tx('כן, פתיחת הפורטל')}
            </button>
            <button type="button" onClick={() => setConfirmPortal(false)} className="min-h-11 flex-1 rounded-xl border border-slate-700 text-slate-300">
              {tx('ביטול')}
            </button>
          </div>
          {turnOn.isError && <p role="alert" className="text-red-300">{(turnOn.error as Error).message}</p>}
        </div>
      ) : (
        <button type="button" onClick={() => setConfirmPortal(true)} className="min-h-11 w-full rounded-xl border border-sky-500/50 text-sm text-sky-300">
          {tx('פתיחת פורטל לעובדים')}
        </button>
      ))}

      {confirmNew ? (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <p>{tx('הקישור הישן וכל היומנים שכבר נוספו יפסיקו להתעדכן, וכל עובד יצטרך להוסיף שוב. צריך לשלוח לקבוצה את הקישור החדש.')}</p>
          <div className="flex gap-2">
            <button type="button" disabled={change.isPending} onClick={() => change.mutate(true)} className="min-h-11 flex-1 rounded-xl bg-amber-400 font-semibold text-slate-950 disabled:opacity-50">
              {tx('כן, קישור חדש')}
            </button>
            <button type="button" onClick={() => setConfirmNew(false)} className="min-h-11 flex-1 rounded-xl border border-slate-700 text-slate-300">
              {tx('ביטול')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={() => setConfirmNew(true)} className="min-h-11 flex-1 rounded-xl border border-slate-700 text-sm text-slate-300">
            {closed ? tx('פתיחה מחדש עם קישור חדש') : tx('קישור חדש')}
          </button>
          {!closed && (
            <button type="button" disabled={change.isPending} onClick={() => change.mutate(false)} className="min-h-11 flex-1 rounded-xl border border-slate-700 text-sm text-slate-300 disabled:opacity-50">
              {tx('סגירת הקישור')}
            </button>
          )}
        </div>
      )}
      {change.isError && <p role="alert" className="text-sm text-red-300">{(change.error as Error).message}</p>}
      <button type="button" onClick={done} className="min-h-12 w-full rounded-xl border border-slate-700 text-slate-300">
        {tx('סגירה')}
      </button>
    </Sheet>
  )
}

/** The portal's phones: who holds a name, and who asks to come in from a new phone (the manager decides). */
function PortalDevices() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['portalDevices'], queryFn: listDevices, refetchInterval: 20_000 })
  const decide = useMutation({
    mutationFn: ({ action, workerId }: { action: 'approve' | 'reject' | 'disconnect'; workerId: string }) => decideDevice(action, workerId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['portalDevices'] }),
  })
  const rows = list.data?.devices ?? []
  const button = 'min-h-10 rounded-lg border px-3 text-sm disabled:opacity-50'
  return (
    <section className="space-y-2 rounded-xl border border-slate-800 p-3" aria-label={tx('מכשירי העובדים')}>
      <p className="text-sm font-medium text-slate-200">{tx('הפורטל פתוח. מכשירי העובדים:')}</p>
      {list.isError && <p role="alert" className="text-sm text-red-300">{(list.error as Error).message}</p>}
      {list.isSuccess && rows.length === 0 && <p className="text-sm text-slate-400">{tx('עוד אף עובד לא נכנס.')}</p>}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.workerId} className={`space-y-1 rounded-lg border p-2 ${r.pendingLabel ? 'border-amber-500/50' : 'border-slate-800'}`}>
            <p className="text-sm font-semibold">{r.name}</p>
            {r.pendingLabel ? (
              <>
                <p className="text-xs text-amber-200">{tx('מבקש להיכנס ממכשיר חדש: {v}', { v: r.pendingLabel })}</p>
                <div className="flex gap-2">
                  <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ action: 'approve', workerId: r.workerId })} className={`${button} flex-1 border-emerald-500/60 text-emerald-300`}>
                    {tx('אישור')}
                  </button>
                  <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ action: 'reject', workerId: r.workerId })} className={`${button} flex-1 border-slate-700 text-slate-300`}>
                    {tx('דחייה')}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-400">{r.last ? tx('נכנס לאחרונה: {v}', { v: new Date(r.last).toLocaleString() }) : tx('מחובר')}</p>
                <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ action: 'disconnect', workerId: r.workerId })} className={`${button} border-slate-700 text-slate-300`}>
                  {tx('ניתוק')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

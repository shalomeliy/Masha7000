import { lazy, Suspense, useEffect, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { Sheet } from '../../components/Sheet'
import { useSettings } from '../../lib/data/useFeatures'
import { dailyReport, scheduleOf, sendDue, type ReportItem } from '../../lib/dailyReport'
import { onReportOpen, takeReportOpen } from '../../lib/dailyReportOpen'
import type { GapContext } from '../../lib/gaps'
import type { ShiftRecord, Worker } from '../../types/models'
import { tx } from '../../i18n'

// "דוח יומי" on the calendar (the owner's request, 2026-11-28): the jobs of the next two days that
// still have a problem, and missing data. Computed here, free. With the schedule on (Settings > עבודות
// ושיבוץ > דוח יומי, off by default) the report opens by itself at its hour, and the button is orange
// while something is open, until opened that day.

// The worker's form loads only when a worker line is tapped, so the calendar stays light.
const WorkerSheet = lazy(() => import('../workers/WorkersSection').then((m) => ({ default: m.WorkerSheet })))

const SEEN_KEY = 'dailyReport.seen'
const seenOn = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY)
  } catch {
    return null
  }
}
const markSeen = (today: string) => {
  try {
    localStorage.setItem(SEEN_KEY, today)
  } catch {
    // private mode: the button stays orange until the report is clean
  }
}

export function DailyReport({ ctx, today, onOpenShift, compact, small }: { ctx: GapContext; today: string; onOpenShift: (r: ShiftRecord) => void; compact?: boolean; small?: boolean }) {
  const settings = useSettings()
  const schedule = scheduleOf(settings.data)
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(seenOn)
  const [worker, setWorker] = useState<Worker | null>(null)
  const items = dailyReport(ctx, today)
  const alert = items.length > 0 && sendDue(schedule, new Date()) && seen !== today
  const show = () => {
    setOpen(true)
    markSeen(today)
    setSeen(today)
  }
  // The schedule asked for the report (src/App.tsx ReportSchedule): open it here.
  useEffect(() => {
    if (takeReportOpen()) show()
    return onReportOpen(() => takeReportOpen() && show())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const pick = (i: ReportItem) => {
    const r = i.shiftId && ctx.records.find((x) => x.id === i.shiftId)
    const w = i.workerId && ctx.workers.find((x) => x.id === i.workerId)
    setOpen(false)
    if (r) onOpenShift(r)
    else if (w) setWorker(w)
  }
  const group = (g: ReportItem['group'], title: string) => {
    const list = items.filter((i) => i.group === g)
    if (!list.length) return null
    return (
      <div className="space-y-2">
        <h3 className={`text-sm font-semibold ${g === 'urgent' ? 'text-red-300' : 'text-amber-300'}`}>{title}</h3>
        <ul className="space-y-2">
          {list.map((i) => (
            <li key={i.key}>
              <button type="button" onClick={() => pick(i)} className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-start text-sm leading-snug text-slate-100 active:bg-slate-800">
                {i.text}
              </button>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={show}
          aria-label={items.length ? tx('דוח יומי ({n} לטיפול)', { n: items.length }) : tx('דוח יומי: הכל מסודר')}
          className={`relative flex items-center justify-center ${small ? `size-9 rounded-lg ${alert ? 'bg-amber-500/25 text-amber-200' : 'bg-slate-800 text-slate-100'}` : `size-11 rounded-xl border ${alert ? 'border-amber-500 bg-amber-500/15 text-amber-200' : 'border-slate-700 text-slate-300'}`}`}
        >
          <ClipboardList size={small ? 18 : 20} aria-hidden />
          {items.length > 0 && (
            <span aria-hidden className="absolute -end-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-slate-600 px-1 text-[11px] font-bold text-white">
              {items.length}
            </span>
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={show}
          className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border text-sm font-semibold ${alert ? 'border-amber-500 bg-amber-500/15 text-amber-200' : 'border-slate-700 text-slate-300'}`}
        >
          <ClipboardList size={18} aria-hidden />
          {items.length ? tx('דוח יומי ({n} לטיפול)', { n: items.length }) : tx('דוח יומי: הכל מסודר')}
        </button>
      )}
      <Sheet open={open} title={tx('דוח יומי')} onClose={() => setOpen(false)}>
        <div className="space-y-4">
          {items.length === 0 && <p className="text-sm text-emerald-300">{tx('אין חוסרים ואין בעיות למחר ולמחרתיים.')}</p>}
          {group('urgent', tx('דחוף: מחר ומחרתיים'))}
          {group('data', tx('פרטים חסרים'))}
          <p className="text-xs text-slate-400">{tx('שליחה אוטומטית, שעה ותדירות: בהגדרות > עבודות ושיבוץ > דוח יומי. אפשר גם לשאול את Shali "מה בדוח היומי".')}</p>
        </div>
      </Sheet>
      {worker && (
        <Suspense fallback={null}>
          <WorkerSheet editing={worker} onClose={() => setWorker(null)} />
        </Suspense>
      )}
    </>
  )
}

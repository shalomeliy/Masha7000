import { tx } from '../../i18n'
import { addDays, dayName, showDate } from '../../lib/shifts'
import { todayIso } from '../../lib/dates'
import type { ShiftRecord } from '../../types/models'

// The calendar's header button opens one list of what the manager still has to deal with (the owner's
// request, 2026-12-25): jobs waiting for a day (ToSchedule.tsx), jobs without a full crew, and jobs with
// no place or no description. A tap on a job opens it. Computed from the loaded data, never saved.

const whenText = (date: string) => {
  const today = todayIso()
  return date === today ? tx('היום') : date === addDays(today, 1) ? tx('מחר') : `${dayName(date)} ${showDate(date)}`
}

function Group({ title, jobs, note, onOpen, onPlan }: { title: string; jobs: ShiftRecord[]; note: (r: ShiftRecord) => string; onOpen: (r: ShiftRecord) => void; onPlan?: (jobs: ShiftRecord[]) => void }) {
  if (!jobs.length) return null
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-amber-300">{title}</h3>
        {onPlan && (
          <button type="button" onClick={() => onPlan(jobs)} className="min-h-9 shrink-0 rounded-full bg-sky-500 px-3 text-xs font-semibold text-slate-950">
            {tx('שבץ הכל')}
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {jobs.map((r) => (
          <li key={r.id} className="flex items-stretch gap-2">
            <button type="button" onClick={() => onOpen(r)} className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 p-3 text-start text-sm leading-snug text-slate-100 active:bg-slate-800">
              <span className="font-semibold">{whenText(r.date)}</span> · {r.location.trim() || tx('ללא מיקום')}
              <span className="block text-slate-400">{note(r)}</span>
            </button>
            {onPlan && (
              <button type="button" onClick={() => onPlan([r])} className="min-h-11 shrink-0 rounded-xl border border-sky-500 px-3 text-sm font-semibold text-sky-300">
                {tx('שבץ')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OpenItems({ unfilled, noDetails, onOpen, onPlan }: { unfilled: ShiftRecord[]; noDetails: ShiftRecord[]; onOpen: (r: ShiftRecord) => void; onPlan: (jobs: ShiftRecord[]) => void }) {
  return (
    <>
      <Group
        title={tx('עבודות ללא שיבוץ מלא')}
        jobs={unfilled}
        note={(r) => (r.crew.length ? tx('חסרים עובדים') : tx('אין אף עובד משובץ'))}
        onOpen={onOpen}
        onPlan={onPlan}
      />
      <Group
        title={tx('עבודות עם פרטים חסרים')}
        jobs={noDetails}
        note={(r) => [!r.location.trim() && tx('חסר מיקום'), !r.jobDescription.trim() && tx('חסר תיאור עבודה')].filter(Boolean).join(', ')}
        onOpen={onOpen}
      />
    </>
  )
}

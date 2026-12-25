import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Sheet, inputClass } from '../../components/Sheet'
import { fullName, tagNames } from '../../lib/catalog'
import { useDriveList } from '../../lib/data/useDriveList'
import { dayName, showDate } from '../../lib/shifts'
import { jobVehicleText } from '../../lib/vehicles'
import type { PendingJob, ShiftRecord } from '../../types/models'
import { tx } from '../../i18n'
import { OUTCOMES } from './outcomes'

// The magnifier on the calendar (the owner, 2026-12-25): one search box over every job (calendar jobs,
// closed ones too, and jobs waiting for a day), matching any value a job has: place, description, day
// and date, kind, workers, vehicle, certification, how it was closed and why. Every word typed must be
// found (in any order). Computed on the phone from the loaded lists, nothing is sent anywhere.

const norm = (s: string) => s.toLowerCase().replace(/[\u0591-\u05c7"'׳״]/g, '')
const MAX = 50

type Hit = { key: string; shift?: ShiftRecord; job?: PendingJob; text: string }

export function SearchButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label={tx('חיפוש בעבודות')} onClick={onClick} className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-slate-700 text-slate-300">
      <Search size={20} aria-hidden />
    </button>
  )
}

export function JobSearch({ open, onClose, onOpenShift }: { open: boolean; onClose: () => void; onOpenShift: (r: ShiftRecord) => void }) {
  const shifts = useDriveList('shifts')
  const pending = useDriveList('pendingJobs')
  const workers = useDriveList('workers')
  const defs = useDriveList('shiftDefinitions')
  const certs = useDriveList('certifications')
  const reasons = useDriveList('postponeReasons')
  const vehicles = useDriveList('vehicles')
  const [q, setQ] = useState('')

  const hits = useMemo<Hit[]>(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean)
    if (!terms.length || !open) return []
    const certName = (ids: string[]) => tagNames(ids, certs.items).join(' ')
    const slots = (r: { staffing: { certificationIds?: string[] }[] }) => r.staffing.map((s) => certName(s.certificationIds ?? [])).join(' ')
    const out: Hit[] = []
    for (const r of shifts.items) {
      const crew = r.crew.map((c) => workers.items.find((w) => w.id === c.workerId)).filter((w) => !!w).map((w) => fullName(w!))
      const def = defs.items.find((x) => x.id === r.shiftDefinitionId)?.name ?? ''
      const outcome = OUTCOMES.find((o) => o.id === r.closure?.outcome)?.label ?? ''
      const why = r.closure ? tagNames(r.closure.reasonIds, reasons.items).join(' ') : ''
      const dateWords = `${r.date} ${showDate(r.date)} ${dayName(r.date)} ${r.date.split('-').reverse().join('.')}`
      const hay = norm(
        [r.location, r.jobDescription, def, crew.join(' '), slots(r), dateWords, r.startTime, r.endDate, r.endTime, jobVehicleText(r, vehicles.items), outcome, why, r.closure?.note, r.closure?.followUp?.location, r.closure?.followUp?.jobDescription, r.nextJob?.location, r.nextJob?.jobDescription, r.urgent ? 'דחוף דחופה' : '']
          .filter(Boolean)
          .join(' '),
      )
      if (terms.every((t) => hay.includes(t))) out.push({ key: r.id, shift: r, text: [crew.join(', '), outcome].filter(Boolean).join(' · ') })
    }
    for (const j of pending.items) {
      if (j.scheduledShiftId && shifts.items.some((r) => r.id === j.scheduledShiftId)) continue
      const def = defs.items.find((x) => x.id === j.shiftDefinitionId)?.name ?? ''
      const hay = norm([j.location, j.jobDescription, def, slots(j), jobVehicleText(j, vehicles.items), j.note, tx('מחכה ליום')].filter(Boolean).join(' '))
      if (terms.every((t) => hay.includes(t))) out.push({ key: j.id, job: j, text: '' })
    }
    // Newest day first; jobs waiting for a day at the end.
    return out.sort((a, b) => (b.shift?.date ?? '').localeCompare(a.shift?.date ?? ''))
  }, [q, open, shifts.items, pending.items, workers.items, defs.items, certs.items, reasons.items, vehicles.items])

  const shown = hits.slice(0, MAX)
  return (
    <Sheet open={open} title={tx('חיפוש בעבודות')} onClose={onClose}>
      <div className="space-y-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tx('חיפוש לפי כל ערך: מקום, תיאור, עובד, תאריך, רכב')}
          aria-label={tx('חיפוש בעבודות')}
          className={inputClass}
        />
        {q.trim() && hits.length === 0 && <p className="text-sm text-slate-400">{tx('לא נמצאו עבודות')}</p>}
        {hits.length > 0 && <p className="text-xs text-slate-400">{tx('{n} תוצאות', { n: hits.length })}</p>}
        <ul className="space-y-2">
          {shown.map((h) => {
            const r = h.shift
            const place = (r?.location || h.job?.location || '').trim()
            const desc = (r?.jobDescription || h.job?.jobDescription || '').split('\n')[0]
            const body = (
              <>
                <span className="font-semibold">{r ? `${dayName(r.date)} ${showDate(r.date)}${r.date.slice(0, 4) !== new Date().getFullYear().toString() ? `.${r.date.slice(2, 4)}` : ''}` : tx('מחכה ליום')}</span>
                {place && <span> · {place}</span>}
                {desc && <span className="block text-slate-300">{desc}</span>}
                {h.text && <span className="block text-slate-400">{h.text}</span>}
              </>
            )
            return (
              <li key={h.key}>
                {r ? (
                  <button type="button" onClick={() => onOpenShift(r)} className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-start text-sm leading-snug text-slate-100 active:bg-slate-800">
                    {body}
                  </button>
                ) : (
                  <div className="rounded-xl border border-amber-500/40 bg-slate-900 p-3 text-sm leading-snug text-slate-100">{body}</div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Sheet>
  )
}

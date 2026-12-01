import { tx } from '../../i18n'
import { useState } from 'react'
import { DictationField } from '../../components/DictationField'
import { Chips, Field, inputClass, Sheet, SheetActions } from '../../components/Sheet'
import { Suggestions } from '../../components/Suggestions'
import { useDriveList } from '../../lib/data/useDriveList'
import { applyClosure, closureError } from '../../lib/shifts'
import type { ClosureOutcome, ShiftRecord } from '../../types/models'
import { OUTCOMES } from './outcomes'
import { asTaskList, oneLine } from '../../lib/taskList'

// Closing a job ("סטטוס ביצוע"): done, partial, postponed (reasons and/or a note), or cancelled (an optional note).
// Partial either reopens the same task, or closes it and opens a linked follow-up task with what is left.
// Postponed and partial both leave a task in "לשיבוץ"; cancelled, like done, leaves nothing.

type PartialMode = 'reopen' | 'followUp'

export function CloseSheet({ shift, onClose }: { shift: ShiftRecord | null; onClose: () => void }) {
  const shifts = useDriveList('shifts')
  const pending = useDriveList('pendingJobs')
  return (
    <Sheet open={shift !== null} title={tx('סטטוס ביצוע')} onClose={onClose} locked={shifts.saving || pending.saving}>
      {shift && <CloseForm shift={shift} onDone={onClose} />}
    </Sheet>
  )
}

function CloseForm({ shift, onDone }: { shift: ShiftRecord; onDone: () => void }) {
  const shifts = useDriveList('shifts')
  const pending = useDriveList('pendingJobs')
  const reasons = useDriveList('postponeReasons')
  const [outcome, setOutcome] = useState<ClosureOutcome | null>(shift.closure?.outcome ?? null)
  const [note, setNote] = useState(shift.closure?.note ?? '')
  const [reasonIds, setReasonIds] = useState(shift.closure?.reasonIds ?? [])
  const prior = shift.closure?.outcome === 'partial' ? shift.closure : undefined
  const [mode, setMode] = useState<PartialMode | null>(prior ? (prior.followUp ? 'followUp' : 'reopen') : null)
  const [followUp, setFollowUp] = useState(prior?.followUp ?? { location: shift.location, jobDescription: '' })
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const write = async (closure: Parameters<typeof applyClosure>[3]) => {
    const next = applyClosure(shifts.items, pending.items, shift.id, closure)
    let shiftSaved = false
    setBusy(true)
    setSaveError(null)
    try {
      // The shift first: a retry re-applies the same closure, and the waiting job is matched by shift.
      await shifts.save(next.records)
      shiftSaved = true
      if (next.pending !== pending.items) await pending.save(next.pending)
      onDone()
    } catch (e) {
      if (shiftSaved) setError(tx('הסגירה נשמרה, אבל רשימת העבודות שמחכות ליום עוד לא עודכנה. לחץ שוב על הכפתור כדי להשלים.'))
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }

  const save = () => {
    if (!outcome) return setError(tx('צריך לבחור איך העבודה הסתיימה'))
    if (outcome === 'partial' && !mode) return setError(tx('צריך לבחור מה קורה עם מה שנשאר'))
    const closure = {
      outcome,
      note: outcome === 'done' ? undefined : note.trim() || undefined,
      reasonIds: outcome === 'postponed' ? reasonIds : [],
      followUp:
        outcome === 'partial' && mode === 'followUp'
          ? { location: followUp.location.trim(), jobDescription: asTaskList(followUp.jobDescription) }
          : undefined,
      closedAt: new Date().toISOString(),
    }
    const err = closureError(closure)
    setError(err)
    if (!err) write(closure)
  }

  return (
    <>
      <p className="text-sm text-slate-400">
        {[shift.location, oneLine(shift.jobDescription)].filter(Boolean).join(' · ')}
      </p>
      <div role="radiogroup" aria-label={tx('איך העבודה הסתיימה')} className="grid grid-cols-2 gap-2">
        {OUTCOMES.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={outcome === o.id}
            onClick={() => setOutcome(o.id)}
            className={`min-h-14 rounded-xl border px-2 text-sm font-semibold ${outcome === o.id ? o.tone : 'border-slate-700 text-slate-300'}`}
          >
            {o.label}
          </button>
        ))}
      </div>

      {outcome === 'postponed' && (
        <div className="space-y-1">
          <span className="text-sm text-slate-300">{tx('סיבת הדחייה')}</span>
          {reasons.items.length ? (
            <Chips options={reasons.items} selected={reasonIds} onToggle={(id) => setReasonIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))} />
          ) : (
            <p className="text-sm text-amber-300">{tx('עוד אין רשימת סיבות. אפשר להוסיף אותה בהגדרות, תחת "עבודות ושיבוץ", או לכתוב את הסיבה כאן למטה.')}</p>
          )}
        </div>
      )}
      {outcome === 'partial' && (
        <>
          <DictationField label={tx('מה בוצע (לא חובה)')} value={note} onChange={setNote} />
          <div role="radiogroup" aria-label={tx('מה קורה עם מה שנשאר')} className="space-y-2">
            <span className="text-sm text-slate-300">{tx('מה קורה עם מה שנשאר?')}</span>
            {(
              [
                ['reopen', tx('לפתוח מחדש את אותה משימה'), tx('המשימה חוזרת כמו שהיא לרשימת העבודות שמחכות ליום, בראש היומן.')],
                ['followUp', tx('לסגור ולפתוח משימת המשך'), tx('המשימה הזו נסגרת. אתה כותב מה נשאר, וזו משימה חדשה שמקושרת אליה.')],
              ] as const
            ).map(([id, title, explain]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={mode === id}
                onClick={() => setMode(id)}
                className={`block w-full rounded-xl border p-3 text-start ${mode === id ? 'border-sky-500 bg-sky-500/10' : 'border-slate-700'}`}
              >
                <span className="block font-semibold">{title}</span>
                <span className="block text-sm text-slate-400">{explain}</span>
              </button>
            ))}
          </div>
          {mode === 'followUp' && (
            <div className="space-y-3 rounded-xl border border-sky-500/40 p-3">
              <span className="block font-semibold text-sky-300">{tx('משימת ההמשך')}</span>
              <Field label={tx('מיקום')}>
                <input value={followUp.location} onChange={(e) => setFollowUp((f) => ({ ...f, location: e.target.value }))} className={inputClass} />
              </Field>
              <Suggestions list="places" value={followUp.location} onPick={(location) => setFollowUp((f) => ({ ...f, location }))} />
              <DictationField label={tx('מה נשאר לעשות')} value={followUp.jobDescription} tasks onChange={(v) => setFollowUp((f) => ({ ...f, jobDescription: v }))} />
            </div>
          )}
        </>
      )}
      {outcome === 'postponed' && <DictationField label={tx('פרטים נוספים (לא חובה אם בחרת סיבה)')} value={note} onChange={setNote} />}
      {outcome === 'cancelled' && <DictationField label={tx('למה בוטלה (לא חובה)')} value={note} onChange={setNote} />}
      {(outcome === 'partial' || outcome === 'postponed') && <p className="text-sm text-slate-400">{tx('העבודה תופיע בראש היומן, ברשימת העבודות שמחכות ליום, עד שתשבץ אותה.')}</p>}

      <SheetActions
        onSave={save}
        onCancel={onDone}
        onDelete={shift.closure ? () => write(undefined) : undefined}
        deleteWarning={tx('לבטל את הסגירה? העבודה תחזור להיות פתוחה, כאילו לא נסגרה.')}
        deleteLabel={tx('ביטול הסגירה')}
        confirmLabel={tx('כן, לבטל')}
        busy={busy}
        error={error}
        saveError={saveError}
      />
    </>
  )
}

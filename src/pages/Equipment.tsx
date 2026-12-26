import { tx } from '../i18n'
import { useState } from 'react'
import { AlertTriangle, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { ChoiceList } from '../components/ChoiceList'
import { DateField } from '../components/DateField'
import { DriveError } from '../components/DriveError'
import { Field, inputClass, Sheet, SheetActions } from '../components/Sheet'
import { newId, upsert } from '../lib/catalog'
import { useDriveList } from '../lib/data/useDriveList'
import { todayIso } from '../lib/dates'
import {
  blankItem,
  cleanItem,
  CONDITIONS,
  conditionName,
  dateText,
  EQUIPMENT_TYPES,
  filterItems,
  hasSamples,
  inspectionLate,
  isSample,
  itemError,
  SAMPLE_COUNT,
  sampleItems,
  typeName,
  withoutSamples,
} from '../lib/equipment'
import type { EquipmentItem } from '../types/models'
import { EditMark, EmptyState } from './workers/common'

// "ציוד" (the user's request, 2026-12-19, in place of the "יומן אישי" tab): the department's gear by type,
// each with model, last inspection, quantity, condition and place. Search, filter by type, add, edit, delete.
// Example gear is added only by a button with a confirmation, and removed with one button.

const CONDITION_STYLE: Record<string, string> = { good: 'text-emerald-300', check: 'text-amber-300', out: 'text-red-300' }

export function Equipment() {
  const gear = useDriveList('equipment')
  const today = todayIso()
  const [editing, setEditing] = useState<EquipmentItem | null>(null)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [asking, setAsking] = useState<'add' | 'remove' | null>(null)
  const [bulkError, setBulkError] = useState<unknown>(null)

  const shown = filterItems(gear.items, query, type)
  const samples = gear.items.filter(isSample).length
  const blank = () => setEditing(blankItem(newId()))

  const bulk = async (next: EquipmentItem[]) => {
    setBulkError(null)
    try {
      await gear.save(next)
      setAsking(null)
    } catch (e) {
      setBulkError(e)
    }
  }

  // Examples never appear by themselves: a button, then a second "yes".
  const sampleBox = (
    <div className="space-y-2 rounded-2xl border border-dashed border-slate-700 p-3">
      {asking === null ? (
        hasSamples(gear.items) ? (
          <button type="button" onClick={() => setAsking('remove')} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-500/60 text-sm font-semibold text-red-300">
            <Trash2 size={18} aria-hidden />
            {tx('מחיקת פריטי הדוגמה')}
          </button>
        ) : (
          <button type="button" onClick={() => setAsking('add')} className="min-h-11 w-full rounded-xl border border-sky-500/60 text-sm font-semibold text-sky-300">
            {tx('הוספת {n} פריטי דוגמה', { n: SAMPLE_COUNT })}
          </button>
        )
      ) : (
        <div className="space-y-2">
          <p className={`text-sm ${asking === 'remove' ? 'text-red-200' : 'text-slate-200'}`}>
            {asking === 'remove' ? tx('למחוק את {n} פריטי הדוגמה? פריטים שהוספת בעצמך לא יימחקו.', { n: samples }) : tx('להוסיף {n} פריטי דוגמה לחשבון שלך? אפשר למחוק את כולם בלחיצה אחת.', { n: SAMPLE_COUNT })}
          </p>
          {bulkError != null && <DriveError error={bulkError} action="save" />}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={gear.saving}
              onClick={() => void bulk(asking === 'remove' ? withoutSamples(gear.items) : [...gear.items, ...sampleItems(today)])}
              className={`min-h-11 flex-1 rounded-xl font-semibold text-slate-950 disabled:opacity-50 ${asking === 'remove' ? 'bg-red-500' : 'bg-sky-500'}`}
            >
              {gear.saving ? (asking === 'remove' ? tx('מוחק...') : tx('מוסיף...')) : asking === 'remove' ? tx('כן, למחוק') : tx('כן, להוסיף')}
            </button>
            <button type="button" disabled={gear.saving} onClick={() => (setAsking(null), setBulkError(null))} className="min-h-11 flex-1 rounded-xl border border-slate-700 text-slate-300">
              {tx('לא')}
            </button>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <section className="space-y-4 px-4 pt-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{tx('ציוד')}</h1>
        {gear.query.isSuccess && (
          <button type="button" onClick={blank} aria-label={tx('הוספת פריט')} className="flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-sm font-semibold text-white active:bg-sky-700">
            {tx('הוסף')}
            <Plus size={16} aria-hidden />
          </button>
        )}
      </div>

      {gear.query.isError ? (
        <DriveError error={gear.query.error} action="load" onRetry={() => gear.query.refetch()} />
      ) : gear.query.isPending ? (
        <p className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={18} aria-hidden />
          {tx('טוען מגוגל דרייב...')}
        </p>
      ) : gear.items.length === 0 ? (
        <>
          <EmptyState text={tx('עוד אין ציוד. מוסיפים כל כלי פעם אחת, עם הדגם, הכמות והמקום שבו הוא נמצא.')} addLabel={tx('הוספת פריט')} onAdd={blank} />
          {sampleBox}
        </>
      ) : (
        <>
          <label className="relative block">
            <Search size={18} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('חיפוש ציוד')} aria-label={tx('חיפוש ציוד')} className={`${inputClass} ps-10`} />
          </label>
          <ChoiceList
            ariaLabel={tx('סינון לפי סוג')}
            value={type}
            onChange={setType}
            options={[{ value: '', label: tx('כל הסוגים') }, ...EQUIPMENT_TYPES.map((t) => ({ value: t, label: typeName(t) }))]}
          />

          {shown.length === 0 ? (
            <p className="text-sm text-slate-400">{tx('אין ציוד שמתאים לחיפוש.')}</p>
          ) : (
            <ul className="space-y-2">
              {shown.map((e, i) => (
                <li key={e.id}>
                  {(i === 0 || shown[i - 1].type !== e.type) && <h2 className="px-1 pb-1 pt-2 text-sm font-semibold text-slate-300">{typeName(e.type)}</h2>}
                  <button type="button" onClick={() => setEditing(e)} className="relative flex w-full flex-col gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-4 pe-9 text-start">
                    <EditMark />
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 break-words font-semibold">{e.name}</span>
                      <span className="shrink-0 text-sm text-slate-300">{tx('כמות: {n}', { n: e.quantity })}</span>
                    </span>
                    {e.model && (
                      <span dir="auto" className="text-sm text-slate-300">
                        {e.model}
                      </span>
                    )}
                    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
                      <span className={CONDITION_STYLE[e.condition] ?? 'text-slate-300'}>{conditionName(e.condition)}</span>
                      {e.location && <span className="text-slate-400">{e.location}</span>}
                    </span>
                    <span className={`flex items-center gap-1 text-xs ${inspectionLate(e, today) ? 'text-amber-300' : 'text-slate-400'}`}>
                      {inspectionLate(e, today) && <AlertTriangle size={14} aria-hidden />}
                      {e.lastCheck ? tx('ביקורת אחרונה: {d}', { d: dateText(e.lastCheck) }) : tx('לא נבדק')}
                      {e.lastCheck && inspectionLate(e, today) && ` · ${tx('ביקורת באיחור')}`}
                    </span>
                    {isSample(e) && <span className="text-xs text-slate-500">{tx('דוגמה')}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {sampleBox}
        </>
      )}

      <Sheet open={editing !== null} title={editing && gear.items.some((x) => x.id === editing.id) ? tx('עריכת פריט') : tx('פריט חדש')} onClose={() => setEditing(null)} locked={gear.saving}>
        {editing && <ItemForm item={editing} onDone={() => setEditing(null)} />}
      </Sheet>
    </section>
  )
}

function ItemForm({ item, onDone }: { item: EquipmentItem; onDone: () => void }) {
  const gear = useDriveList('equipment')
  const [draft, setDraft] = useState(item)
  // The quantity is typed as text, so a half-typed number is not forced into a value.
  const [qty, setQty] = useState(String(item.quantity))
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const exists = gear.items.some((x) => x.id === item.id)
  const set = (patch: Partial<EquipmentItem>) => setDraft((d) => ({ ...d, ...patch }))

  const write = async (next: EquipmentItem[]) => {
    setBusy(true)
    setSaveError(null)
    try {
      await gear.save(next)
      onDone()
    } catch (e) {
      setSaveError(e)
    } finally {
      setBusy(false)
    }
  }
  const save = () => {
    const clean = cleanItem({ ...draft, quantity: /^\d+$/.test(qty.trim()) ? Number(qty) : NaN })
    const err = itemError(clean)
    setError(err)
    if (!err) void write(upsert(gear.items, clean))
  }

  return (
    <>
      <Field label={tx('שם הכלי')}>
        <input autoFocus={!exists} type="text" value={draft.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={error !== null && !draft.name.trim()} className={inputClass} />
      </Field>
      <ChoiceList label={tx('סוג')} value={draft.type} onChange={(type) => set({ type })} options={EQUIPMENT_TYPES.map((t) => ({ value: t, label: typeName(t) }))} />
      <Field label={tx('דגם')}>
        <input type="text" dir="auto" value={draft.model} onChange={(e) => set({ model: e.target.value })} className={inputClass} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tx('כמות')}>
          <input type="text" inputMode="numeric" dir="ltr" value={qty} onChange={(e) => setQty(e.target.value)} className={inputClass} />
        </Field>
        <ChoiceList label={tx('מצב')} value={draft.condition} onChange={(condition) => set({ condition })} options={CONDITIONS.map((c) => ({ value: c, label: conditionName(c) }))} />
      </div>
      <DateField label={tx('תאריך ביקורת אחרון')} value={draft.lastCheck} onChange={(lastCheck) => set({ lastCheck })} />
      <Field label={tx('היכן נמצא')}>
        <input type="text" value={draft.location} onChange={(e) => set({ location: e.target.value })} className={inputClass} />
      </Field>
      <SheetActions
        onSave={save}
        onCancel={onDone}
        onDelete={exists ? () => void write(gear.items.filter((x) => x.id !== item.id)) : undefined}
        deleteWarning={tx('למחוק את הפריט? אי אפשר לבטל את זה.')}
        busy={busy}
        error={error}
        saveError={saveError}
      />
    </>
  )
}

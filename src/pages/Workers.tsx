import { tx } from '../i18n'
import { useFeatures } from '../lib/data/useFeatures'
import type { FeatureId } from '../lib/features'
import { useEffect, useState } from 'react'
import { ArrowRight, Loader2, Plus, Search } from 'lucide-react'
import { DriveError } from '../components/DriveError'
import { useDriveList } from '../lib/data/useDriveList'
import { onHint, recentHint, type Hint } from '../lib/hint'
import { WorkersSection, type WorkersTab } from './workers/WorkersSection'

// Certifications and shift templates are edited in Settings; this screen is about people:
// the team list, and one tab per thing the manager does with the team.
const TABS: { id: WorkersTab; label: string }[] = [
  { id: 'team', label: tx('הצוות') },
  { id: 'request', label: tx('אילוצים') },
  { id: 'join', label: tx('הצטרפות') },
]

// The voice assistant's "press here" points at a button that lives in one of the tabs.
const HINT_TAB: Partial<Record<Hint, WorkersTab>> = { requestConstraints: 'request', joinLink: 'join' }

// The tabs of features the team can turn off (Settings > מסכים ותכונות).
const TAB_FEATURE: Partial<Record<WorkersTab, FeatureId>> = { request: 'constraintForm', join: 'joinForm' }

export function Workers() {
  const { isOn } = useFeatures()
  const tabs = TABS.filter((t) => !TAB_FEATURE[t.id] || isOn(TAB_FEATURE[t.id]!))
  const [chosen, setTab] = useState<WorkersTab>(() => {
    const hint = recentHint()
    return (hint && HINT_TAB[hint]) || 'team'
  })
  useEffect(
    () =>
      onHint((id) => {
        const target = HINT_TAB[id]
        if (target) setTab(target)
      }),
    [],
  )
  // 'search' is not a tab: it is a view opened from the title's search button, left with its back button.
  const tab = chosen === 'search' || tabs.some((t) => t.id === chosen) ? chosen : 'team'
  // The workers' cards and forms read the other lists (names, shifts), so they load together.
  const lists = [useDriveList('workers'), useDriveList('certifications'), useDriveList('shiftDefinitions')]
  const loading = lists.some((l) => l.query.isPending)
  const failed = lists.find((l) => l.query.isError)
  // Each press of the title's "add" opens a new worker's form, on the team tab.
  const [addRequest, setAddRequest] = useState(0)
  const add = () => {
    setTab('team')
    setAddRequest((n) => n + 1)
  }

  return (
    <section className="space-y-4 px-4 pt-6">
      {/* The title with a small "add" at its end (left in Hebrew), sized to the title (the user's request). */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{tx('עובדים')}</h1>
        {!loading && !failed && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('search')}
              aria-label={tx('חיפוש')}
              className="flex min-h-9 items-center gap-1 rounded-lg bg-slate-800 px-2.5 text-sm font-semibold text-slate-100 active:bg-slate-700"
            >
              {tx('חיפוש')}
              <Search size={16} aria-hidden />
            </button>
            <button
              type="button"
              onClick={add}
              aria-label={tx('הוספת עובד')}
              className="flex min-h-9 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-sm font-semibold text-white active:bg-sky-700"
            >
              {tx('הוסף')}
              <Plus size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>

      {tab === 'search' ? (
        <button
          type="button"
          onClick={() => setTab('team')}
          className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-medium text-sky-400"
        >
          <ArrowRight size={18} aria-hidden />
          {tx('חזרה לצוות')}
        </button>
      ) : (
        <div role="tablist" aria-label={tx('מה להציג')} className={`grid ${['grid-cols-2', 'grid-cols-2', 'grid-cols-2', 'grid-cols-3'][tabs.length]} rounded-xl bg-slate-900 p-1`}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-11 min-w-0 rounded-lg px-1 text-sm leading-tight font-medium [overflow-wrap:anywhere] ${tab === t.id ? 'bg-slate-700 text-slate-50' : 'text-slate-400'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {failed ? (
        <DriveError error={failed.query.error} action="load" onRetry={() => lists.forEach((l) => l.query.isError && l.query.refetch())} />
      ) : loading ? (
        <p className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={18} aria-hidden />
          {tx('טוען מגוגל דרייב...')}
        </p>
      ) : (
        <div role="tabpanel">
          <WorkersSection tab={tab} addRequest={addRequest} />
        </div>
      )}
    </section>
  )
}

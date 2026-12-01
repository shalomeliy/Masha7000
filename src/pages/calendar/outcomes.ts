import type { ClosureOutcome } from '../../types/models'
import { tx } from '../../i18n'

// How each job outcome ("סטטוס ביצוע") is named and colored, wherever it shows.
export const OUTCOMES: { id: ClosureOutcome; label: string; tone: string }[] = [
  { id: 'done', label: tx('בוצעה במלואה'), tone: 'border-emerald-500 bg-emerald-500/15 text-emerald-200' },
  { id: 'partial', label: tx('בוצעה חלקית'), tone: 'border-amber-500 bg-amber-500/15 text-amber-200' },
  { id: 'postponed', label: tx('נדחתה'), tone: 'border-red-500 bg-red-500/15 text-red-200' },
  { id: 'cancelled', label: tx('בוטלה'), tone: 'border-slate-400 bg-slate-400/15 text-slate-200' },
]

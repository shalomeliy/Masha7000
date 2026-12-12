import type { AppData } from '../assistant'
import type { JobField, PendingJob } from './types'

export const QUESTIONS: Record<JobField, (d: AppData) => string> = {
  date: () => 'באיזה יום?',
  shiftKindId: (d) => `איזו עבודה, ${d.shiftDefinitions.map((s) => s.name).join(', ')}?`,
  location: () => 'איפה?',
  jobDescription: () => 'מה עושים שם?',
  staffing: () => 'כמה אנשים צריך, ועם איזו הסמכה?',
}

/**
 * What a new job cannot be saved without. Everything else may be left out (the user's request,
 * 2026-11-07): with no date it goes to the לשיבוץ list, with a date to the calendar.
 */
export const missingOf = (job: PendingJob['job'], kindOpen = false): JobField[] => [
  // A job with no date may wait in לשיבוץ without a kind when the manager does not know it yet.
  ...(job.shiftKindId || (kindOpen && !job.date) ? [] : (['shiftKindId'] as const)),
  ...(job.location || job.jobDescription ? [] : (['location'] as const)),
  ...((job.autoAssign || job.crew?.length) && !job.date ? (['date'] as const) : []), // people are assigned only to a dated job
]

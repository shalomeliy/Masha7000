export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

// Least privilege: appdata = only this app's hidden Drive folder;
// calendar.app.created = only calendars this app creates (Smart Shifts) and their events.
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/calendar.app.created',
].join(' ')

export const SHIFTS_CALENDAR_NAME = 'Smart Shifts'
export const TIME_ZONE = 'Asia/Jerusalem'

export const DRIVE_FILES = {
  workers: 'workers.json',
  certifications: 'certifications.json',
  shiftDefinitions: 'shift_definitions.json',
  shifts: 'shifts.json',
  pendingJobs: 'pending_jobs.json',
  postponeReasons: 'postpone_reasons.json',
  places: 'places.json',
  jobTypes: 'job_types.json',
  workKinds: 'work_kinds.json',
  departments: 'departments.json',
  constraintWords: 'constraint_words.json',
  settings: 'settings.json',
  assistantNotes: 'assistant_notes.json',
  assistantExamples: 'assistant_examples.json',
  pronunciations: 'pronunciations.json',
  assistantNicknames: 'assistant_nicknames.json',
  approvedWords: 'approved_words.json',
  newWords: 'new_words.json',
  vehicles: 'vehicles.json',
  journal: 'journal.json',
  equipment: 'equipment.json',
} as const

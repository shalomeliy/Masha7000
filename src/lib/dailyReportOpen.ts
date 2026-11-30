// A request to open the daily report's sheet, from the schedule (App) to the calendar's button.
// The calendar may mount after the request, so the request waits until someone takes it.

let waiting = false
const listeners = new Set<() => void>()

export function askReportOpen() {
  waiting = true
  listeners.forEach((l) => l())
}

/** True once per request. */
export function takeReportOpen(): boolean {
  const was = waiting
  waiting = false
  return was
}

export function onReportOpen(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

const SENT_KEY = 'dailyReport.sent'

/** The day the schedule last opened the report on this device. */
export function sentOn(): string | null {
  try {
    return localStorage.getItem(SENT_KEY)
  } catch {
    return null
  }
}

export function markSent(day: string) {
  try {
    localStorage.setItem(SENT_KEY, day)
  } catch {
    // private mode: it may open once more after a reload
  }
}

// The screen the manager was on, kept on this device so a refresh (or reopening the app) returns to it
// instead of the first screen (owner, 2026-12-25). Only the main tab is kept, not what is open inside it.
import type { Tab } from '../components/BottomNav'

const KEY = 'lastTab'
const TABS: readonly Tab[] = ['voice', 'calendar', 'workers', 'journal', 'equipment', 'archive', 'settings']

export function rememberTab(tab: Tab): void {
  try {
    localStorage.setItem(KEY, tab)
  } catch {
    // storage blocked: the next refresh opens the first screen, as before
  }
}

/** The kept tab, or null when there is none or it is not allowed now (turned off, no assistant). */
export function recalledTab(allowed: (tab: Tab) => boolean): Tab | null {
  try {
    const tab = localStorage.getItem(KEY) as Tab | null
    return tab && TABS.includes(tab) && allowed(tab) ? tab : null
  } catch {
    return null
  }
}

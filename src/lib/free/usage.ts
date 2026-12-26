import { iso } from './words'

// ---- How many turns were free this month (shown on the assistant screen, kept on this device) ----

const USAGE_KEY = 'assistant.usage'
export interface Usage {
  month: string
  free: number
  paid: number
}

export function usage(now = new Date()): Usage {
  const month = iso(now).slice(0, 7)
  try {
    const u = JSON.parse(localStorage.getItem(USAGE_KEY) ?? 'null') as Usage | null
    if (u && u.month === month) return u
  } catch {
    // no storage
  }
  return { month, free: 0, paid: 0 }
}

export function countTurn(kind: 'free' | 'paid', now = new Date()): Usage {
  const u = usage(now)
  const next = { ...u, [kind]: u[kind] + 1 }
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(next))
  } catch {
    // no storage: counts until reload
  }
  return next
}

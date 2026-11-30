// Runs the whole existing free-commands suite with the spike pass in front of handleFree.
import { vi } from 'vitest'
vi.mock('../../src/lib/freeCommands', async (orig) => {
  const m: any = await orig()
  const { normalize } = await import('./normalize')
  return { ...m, handleFree: (t: string, d: any, L: any, now = new Date()) => { const n = normalize(t, d, L, now); if ("claude" in n && m.handleFree(t, d, L, now)) console.log("REGRESS", t, n.claude); return 'claude' in n ? null : m.handleFree(n.text, d, L, now) } }
})
await import('../../src/lib/freeCommands.test')

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { tx } from '../i18n'
import { newVersionReady } from '../lib/newVersion'

const EVERY = 30 * 60 * 1000 // also checked while the app stays in front

/** "יש גרסה חדשה": checked when the app comes back to the front, and every half hour. Reloads only on a tap. */
export function NewVersionBar() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD) return
    let alive = true
    const check = () => {
      if (document.visibilityState !== 'visible') return
      void newVersionReady().then((yes) => alive && yes && setReady(true))
    }
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, EVERY)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [])
  if (!ready) return null
  return (
    <div role="status" className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-sky-500/40 bg-sky-950/95 px-4 py-2 text-sm text-sky-100">
      <span>{tx('יש גרסה חדשה של האפליקציה')}</span>
      <button type="button" onClick={() => location.reload()} className="flex min-h-11 items-center gap-2 rounded-xl bg-sky-600 px-4 font-semibold text-white">
        <RefreshCw size={16} aria-hidden />
        {tx('רענן')}
      </button>
    </div>
  )
}

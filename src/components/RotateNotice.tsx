import { useEffect } from 'react'
import { RotateCw } from 'lucide-react'
import { tx } from '../i18n'
import { LANDSCAPE_PHONE_QUERY, lockPortrait } from '../lib/orientationLock'

/** Covers a phone held sideways with a request to turn it upright (the app is portrait only). */
export function RotateNotice() {
  useEffect(() => {
    lockPortrait()
    document.addEventListener('visibilitychange', lockPortrait)
    return () => document.removeEventListener('visibilitychange', lockPortrait)
  }, [])
  return (
    <>
      <style>{`.rotate-notice{display:none}@media ${LANDSCAPE_PHONE_QUERY}{.rotate-notice{display:flex}}`}</style>
      <div
        className="rotate-notice fixed inset-0 z-[9999] flex-col items-center justify-center gap-3 bg-slate-950 p-6 text-center text-slate-100"
        role="alert"
        data-testid="rotate-notice"
      >
        <RotateCw size={40} aria-hidden="true" />
        <p className="text-lg font-semibold">{tx('סובב את המכשיר לאורך')}</p>
      </div>
    </>
  )
}

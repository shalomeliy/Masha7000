import { portalCodeOf } from '../lib/workerPortal'
import { WorkerPortal } from '../pages/worker/WorkerPortal'
import { render } from '../boot'

// The worker portal, opened from WhatsApp: only that page, never the manager's sign-in.
const code = portalCodeOf(window.location.pathname)
if (code) render(<WorkerPortal code={code} />, { installable: false })
else await import('./app')

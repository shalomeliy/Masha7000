import { calendarCodeOf } from '../lib/workerCalendar'
import { WorkerCalendar } from '../pages/WorkerCalendar'
import { render } from '../boot'

// The worker's calendar page, opened from WhatsApp: only that page, never the sign-in.
const code = calendarCodeOf(window.location.pathname)
if (code) render(<WorkerCalendar code={code} />, { installable: false })
else await import('./app')

// The app's Anthropic key pays real money and has a small monthly cap (the user's rule, 2026-11-06:
// a local translation run once used the whole month). So a paid call may only leave from Vercel, or from
// the app's own Cloud Run service in Tel Aviv (stage 3 of docs/specs/israel-hosting-migration-PLAN.md).
// On this machine (dev server, tests, spikes, scripts) every paid call is refused here, before any
// request is made, whatever key is around.

/** True only inside a Vercel deployment (Vercel sets VERCEL=1 there, never locally). */
export function onVercel(e: NodeJS.ProcessEnv = process.env): boolean {
  return e.VERCEL === '1'
}

/** True only inside the app's Cloud Run service: Cloud Run sets K_SERVICE and K_REVISION, and the deploy
 *  (.github/workflows/deploy-cloudrun.yml) adds MASHA_HOST=cloudrun. None of them exists on this machine. */
export function onCloudRun(e: NodeJS.ProcessEnv = process.env): boolean {
  return !!e.K_SERVICE && !!e.K_REVISION && e.MASHA_HOST === 'cloudrun'
}

/** Where a paid call may leave from: Vercel or the app's Cloud Run service. Never this machine. */
export function onTrustedHost(e: NodeJS.ProcessEnv = process.env): boolean {
  return onVercel(e) || onCloudRun(e)
}

/** Throws unless running on Vercel or the app's Cloud Run. Call it right before creating any Anthropic client. */
export function assertPaidCallAllowed(e: NodeJS.ProcessEnv = process.env): void {
  if (!onTrustedHost(e)) throw new Error('Paid Anthropic calls are blocked outside Vercel or Cloud Run (see CLAUDE.md, "Never spend the API key locally")')
}

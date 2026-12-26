/** The app is built for a phone held upright (owner's decision, 2026-12-25). The installed app is locked by the
 *  manifest ("orientation": "portrait"); here the browser is asked too. It only works in an installed or fullscreen
 *  page on Android, and iOS Safari refuses, so RotateNotice covers the screen when a phone is turned sideways. */
export function lockPortrait(): void {
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (t: string) => Promise<void> }
    void o?.lock?.('portrait')?.catch(() => {})
  } catch {
    // not supported here: the notice does the job
  }
}

/** A phone turned sideways: touch screen, wide, and short (a tablet or a desktop window is taller than this). */
export const LANDSCAPE_PHONE_QUERY = '(orientation: landscape) and (pointer: coarse) and (max-height: 500px)'

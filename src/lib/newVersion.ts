// A new version of the app was published while this one stays open (the owner, 2026-12-03: an
// installed app kept in the background for days ran a version from before a fix). The page the
// server serves names its main script by a hash of its content: a different name = a new version.

/** The main script's name in a page's HTML ("/assets/index-CU3lP_Ap.js"), or null. */
export function mainScript(html: string): string | null {
  return /<script[^>]*type="module"[^>]*src="([^"]+)"/.exec(html)?.[1] ?? /<script[^>]*src="([^"]+)"[^>]*type="module"/.exec(html)?.[1] ?? null
}

/** The main script this page runs now. */
export function runningScript(doc: Document = document): string | null {
  const src = doc.querySelector('script[type="module"][src]')?.getAttribute('src')
  return src ? new URL(src, location.origin).pathname : null
}

/** True when the server already serves another version. Never throws: offline is "no". */
export async function newVersionReady(fetcher: typeof fetch = fetch): Promise<boolean> {
  const mine = runningScript()
  if (!mine || !mine.startsWith('/assets/')) return false // dev server: no hashed build
  try {
    const res = await fetcher('/', { cache: 'no-store' })
    if (!res.ok) return false
    const served = mainScript(await res.text())
    return Boolean(served && new URL(served, location.origin).pathname !== mine)
  } catch {
    return false
  }
}

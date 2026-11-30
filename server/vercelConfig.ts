// Reads the rewrites and headers of vercel.json, so the Cloud Run server answers on the same public URLs with
// the same security headers as Vercel. Supports the forms vercel.json uses: a fixed path, ":name" (one part),
// ":name*" (the rest), and a regular expression in parentheses, such as "/(.*)" or the SPA catch-all.

export interface VercelConfig {
  rewrites?: { source: string; destination: string }[]
  headers?: { source: string; headers: { key: string; value: string }[] }[]
}

function toRegExp(source: string): RegExp {
  let out = ''
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (ch === '(') {
      // a regular expression group: copy it as it is, up to its matching ')'
      let depth = 0
      let j = i
      for (; j < source.length; j++) {
        if (source[j] === '\\') {
          j++
          continue
        }
        if (source[j] === '(') depth++
        else if (source[j] === ')' && --depth === 0) break
      }
      out += source.slice(i, j + 1)
      i = j + 1
    } else if (ch === ':') {
      const m = /^:([A-Za-z_]\w*)(\*)?/.exec(source.slice(i))!
      out += m[2] ? `(?<${m[1]}>.*)` : `(?<${m[1]}>[^/]+)`
      i += m[0].length
    } else {
      out += /[.+?^${}|[\]\\]/.test(ch) ? `\\${ch}` : ch
      i++
    }
  }
  return new RegExp(`^${out}$`)
}

export function compileVercelConfig(cfg: VercelConfig) {
  const rewrites = (cfg.rewrites ?? []).map((r) => ({ re: toRegExp(r.source), destination: r.destination }))
  const headers = (cfg.headers ?? []).map((h) => ({ re: toRegExp(h.source), headers: h.headers }))
  return {
    /** The rewritten path and query for a request path, or null when no rewrite matches. The request's own
     *  query is kept and the destination's parameters win, as on Vercel. */
    rewrite(path: string, search: string): string | null {
      for (const r of rewrites) {
        const m = r.re.exec(path)
        if (!m) continue
        const dest = r.destination.replace(/:([A-Za-z_]\w*)\*?/g, (_, n: string) => m.groups?.[n] ?? '')
        const [p, q = ''] = dest.split('?')
        const params = new URLSearchParams(search)
        for (const [k, v] of new URLSearchParams(q)) params.set(k, v)
        const qs = params.toString()
        return qs ? `${p}?${qs}` : p
      }
      return null
    },
    /** Every header whose source matches, later rules overriding earlier ones, as on Vercel. */
    headersFor(path: string): [string, string][] {
      const out = new Map<string, [string, string]>()
      for (const h of headers) if (h.re.test(path)) for (const { key, value } of h.headers) out.set(key.toLowerCase(), [key, value])
      return [...out.values()]
    },
  }
}

import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { pipeline, Readable } from 'node:stream'
import * as assistant from '../api/assistant.js'
import * as forms from '../api/forms.js'
import * as manage from '../api/manage.js'
import * as signin from '../api/signin.js'
import * as v1 from '../api/v1.js'
import { clientIp } from '../api/_lib/http.js'
import { compileVercelConfig, type VercelConfig } from './vercelConfig.js'

// The whole app on Cloud Run in Tel Aviv (stage 3, docs/plans/israel-stage3-PLAN.md): the built site from dist/
// and the same /api handlers Vercel runs, with vercel.json as the one source for the public URLs (rewrites) and
// the security headers, so both hosts answer the same way while Vercel stays the live site.

type Handler = (req: Request) => Response | Promise<Response>
type Entry = Partial<Record<'GET' | 'POST' | 'DELETE', Handler>>
export const ENTRIES: Record<string, Entry> = { assistant, forms, manage, signin, v1 }

/** The largest body any route takes (a recorded sentence for speech-to-text is well under this). */
export const MAX_BODY = 12 * 1024 * 1024

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

class TooBig extends Error {}

async function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length
    if (size > MAX_BODY) throw new TooBig()
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

export function makeHandler(opts: { config: VercelConfig; distDir: string; entries?: Record<string, Entry> }) {
  const cfg = compileVercelConfig(opts.config)
  const entries = opts.entries ?? ENTRIES
  const dist = resolve(opts.distDir)

  async function fileIn(path: string): Promise<string | null> {
    let decoded: string
    try {
      decoded = decodeURIComponent(path)
    } catch {
      return null
    }
    const full = normalize(join(dist, decoded))
    if (full !== dist && !full.startsWith(dist + sep)) return null
    try {
      return (await stat(full)).isFile() ? full : null
    } catch {
      return null
    }
  }

  function send(res: ServerResponse, status: number, headers: Headers, body?: Readable | Buffer | string) {
    const out: Record<string, string | string[]> = {}
    headers.forEach((v, k) => {
      if (k !== 'set-cookie') out[k] = v
    })
    const cookies = headers.getSetCookie()
    if (cookies.length) out['set-cookie'] = cookies
    res.writeHead(status, out)
    if (body === undefined || typeof body === 'string' || Buffer.isBuffer(body)) res.end(body)
    // pipeline: a failing stream ends this answer only (never the process), and a closed browser stops the stream.
    else pipeline(body, res, () => {})
  }

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const host = req.headers.host ?? 'localhost'
    const proto = process.env.K_SERVICE ? 'https' : 'http'
    const url = new URL(req.url ?? '/', `${proto}://${host}`)
    const path = url.pathname
    const headers = new Headers()
    for (const [k, v] of cfg.headersFor(path)) headers.set(k, v)

    try {
      // Not /healthz: Google's front door answers every path ending in z itself, with a 404.
      if (path === '/health') {
        headers.set('content-type', 'application/json')
        headers.set('cache-control', 'no-store')
        const probe = new Request(url, { headers: req.headers as Record<string, string> })
        return send(res, 200, headers, JSON.stringify({ ok: true, ip: clientIp(probe) }))
      }

      // Like Vercel: a real file wins, then the rewrites.
      if (!path.startsWith('/api/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const file = path === '/' ? null : await fileIn(path)
        if (file) {
          headers.set('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
          return send(res, 200, headers, req.method === 'HEAD' ? undefined : createReadStream(file))
        }
      }

      // A function file answers its own path (/api/assistant), as on Vercel; the rewrites cover the rest.
      const direct = /^\/api\/([a-z0-9-]+)$/.exec(path)?.[1]
      const target = direct && Object.hasOwn(entries, direct) ? path + url.search : cfg.rewrite(path, url.search)
      if (!target) {
        headers.set('content-type', 'application/json')
        return send(res, 404, headers, JSON.stringify({ reason: 'not-found' }))
      }

      const t = new URL(target, url)
      if (t.pathname === '/index.html') {
        headers.set('content-type', TYPES['.html'])
        return send(res, 200, headers, await readFile(join(dist, 'index.html')))
      }

      const name = t.pathname.match(/^\/api\/([a-z0-9-]+)$/)?.[1]
      const entry = name && Object.hasOwn(entries, name) ? entries[name] : undefined
      if (!entry) {
        headers.set('content-type', 'application/json')
        return send(res, 404, headers, JSON.stringify({ reason: 'not-found' }))
      }
      const method = req.method as keyof Entry
      const fn = entry[method]
      if (!fn) {
        headers.set('content-type', 'application/json')
        return send(res, 405, headers, JSON.stringify({ reason: 'method-not-allowed' }))
      }

      // The handler sees the rewritten URL, exactly as on Vercel (/api/signin?fn=token).
      const body = await readBody(req)
      const reqHeaders = new Headers()
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) v.forEach((x) => reqHeaders.append(k, x))
        else if (v !== undefined) reqHeaders.set(k, v)
      }
      const request = new Request(new URL(t.pathname + t.search, url), { method: req.method, headers: reqHeaders, body: body ? new Uint8Array(body) : undefined })
      const answer = await fn(request)
      answer.headers.forEach((v, k) => {
        if (k !== 'set-cookie') headers.set(k, v)
      })
      for (const c of answer.headers.getSetCookie()) headers.append('set-cookie', c)
      return send(res, answer.status, headers, answer.body ? Readable.fromWeb(answer.body as import('node:stream/web').ReadableStream) : undefined)
    } catch (e) {
      if (e instanceof TooBig) {
        headers.set('content-type', 'application/json')
        return send(res, 413, headers, JSON.stringify({ reason: 'too-big' }))
      }
      console.error('server error', (e as Error).message?.slice(0, 300))
      if (!res.headersSent) {
        headers.set('content-type', 'application/json')
        send(res, 500, headers, JSON.stringify({ reason: 'server-error' }))
      } else res.destroy()
    }
  }
}

export async function start(port = Number(process.env.PORT) || 8080) {
  const root = process.cwd()
  const config = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8')) as VercelConfig
  const server = createServer(makeHandler({ config, distDir: join(root, 'dist') }))
  // Shali's answers stream for up to 60 seconds (Vercel's maxDuration for assistant).
  server.requestTimeout = 70_000
  server.listen(port, () => console.log(`listening on ${port}`))
  return server
}


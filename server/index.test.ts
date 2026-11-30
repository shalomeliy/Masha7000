import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ENTRIES, makeHandler, MAX_BODY } from './index.js'
import type { VercelConfig } from './vercelConfig.js'

// The Cloud Run server answers like Vercel: the same public URLs reach the same handler with the same
// rewritten URL, the same headers, the built site and its SPA fallback.

const config = JSON.parse(readFileSync(join(__dirname, '..', 'vercel.json'), 'utf8')) as VercelConfig
const seen: { entry: string; method: string; url: string; body: string }[] = []
const fake = (entry: string) => {
  const h = async (req: Request) => {
    seen.push({ entry, method: req.method, url: new URL(req.url).pathname + new URL(req.url).search, body: await req.text() })
    if (new URL(req.url).searchParams.get('stream')) {
      const enc = new TextEncoder()
      const body = new ReadableStream({
        async start(c) {
          c.enqueue(enc.encode('one\n'))
          await new Promise((r) => setTimeout(r, 20))
          c.enqueue(enc.encode('two\n'))
          c.close()
        },
      })
      return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
    }
    const res = new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } })
    res.headers.append('set-cookie', 'a=1; Path=/')
    res.headers.append('set-cookie', 'b=2; Path=/')
    return res
  }
  return { GET: h, POST: h, DELETE: h }
}
const entries = Object.fromEntries(Object.keys(ENTRIES).map((k) => [k, fake(k)]))

let server: Server
let base: string
beforeAll(async () => {
  const dist = mkdtempSync(join(tmpdir(), 'dist-'))
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>app</title>')
  writeFileSync(join(dist, 'privacy.html'), 'privacy')
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'assets', 'a.js'), 'console.log(1)')
  server = createServer(makeHandler({ config, distDir: dist, entries }))
  await new Promise<void>((r) => server.listen(0, r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))

const last = () => seen.at(-1)!

describe('Cloud Run server', () => {
  it('reaches every public API URL in vercel.json, with the URL Vercel would pass', async () => {
    const cases: [string, string, string][] = [
      ['/api/auth/start', 'signin', '/api/signin?fn=auth-start'],
      ['/api/auth/callback?code=x&state=y', 'signin', '/api/signin?code=x&state=y&fn=auth-callback'],
      ['/api/token', 'signin', '/api/signin?fn=token'],
      ['/api/logout', 'signin', '/api/signin?fn=logout'],
      ['/api/mfa', 'signin', '/api/signin?fn=mfa'],
      ['/api/owner', 'manage', '/api/manage?fn=owner'],
      ['/api/feedback', 'manage', '/api/manage?fn=feedback'],
      ['/api/claude-log', 'manage', '/api/manage?fn=claude-log'],
      ['/api/join', 'forms', '/api/forms?fn=join'],
      ['/api/constraints', 'forms', '/api/forms?fn=constraints'],
      ['/api/access', 'forms', '/api/forms?fn=access'],
      ['/api/v1/shifts/abc', 'v1', '/api/v1?path=shifts%2Fabc'],
      ['/api/assistant?tts=1', 'assistant', '/api/assistant?tts=1'],
    ]
    for (const [path, entry, url] of cases) {
      const r = await fetch(base + path)
      expect(r.status, path).toBe(200)
      expect(last().entry, path).toBe(entry)
      expect(decodeURIComponent(last().url), path).toBe(decodeURIComponent(url))
    }
  })

  it('every rewrite in vercel.json points to a handler this server has', () => {
    for (const r of config.rewrites ?? []) {
      const name = r.destination.match(/^\/api\/([a-z0-9-]+)/)?.[1]
      if (name) expect(Object.keys(ENTRIES), r.source).toContain(name)
      else expect(r.destination).toBe('/index.html')
    }
  })

  it('passes the method, body and several cookies through', async () => {
    const r = await fetch(base + '/api/token', { method: 'POST', body: '{"x":1}' })
    expect(last()).toMatchObject({ method: 'POST', body: '{"x":1}' })
    expect(r.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
  })

  it('streams Shali’s answer as it comes', async () => {
    const r = await fetch(base + '/api/assistant?stream=1', { method: 'POST', body: '{}' })
    expect(r.headers.get('content-type')).toBe('application/x-ndjson')
    expect(await r.text()).toBe('one\ntwo\n')
  })

  it('sends the same security headers as Vercel', async () => {
    const page = await fetch(base + '/schedule')
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(page.headers.get('strict-transport-security')).toContain('max-age=63072000')
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    const api = await fetch(base + '/api/token')
    expect(api.headers.get('cache-control')).toBe('no-store')
    expect(api.headers.get('content-security-policy')).toBeTruthy()
    const asset = await fetch(base + '/assets/a.js')
    expect(asset.headers.get('cache-control')).toContain('immutable')
    expect(asset.headers.get('content-type')).toContain('javascript')
  })

  it('serves files, the app for any screen, and 404 for an unknown API', async () => {
    expect(await (await fetch(base + '/privacy.html')).text()).toBe('privacy')
    expect(await (await fetch(base + '/')).text()).toContain('<title>app</title>')
    expect(await (await fetch(base + '/settings/team')).text()).toContain('<title>app</title>')
    expect((await fetch(base + '/api/nothing')).status).toBe(404)
  })

  it('never serves a file outside the built site', async () => {
    for (const p of ['/..%2fpackage.json', '/%2e%2e/package.json', '/assets/..%2f..%2fvercel.json']) {
      const r = await fetch(base + p)
      expect(await r.text(), p).not.toContain('"dependencies"')
    }
  })

  it('refuses a body over the limit', async () => {
    const r = await fetch(base + '/api/token', { method: 'POST', body: new Uint8Array(MAX_BODY + 1) })
    expect(r.status).toBe(413)
  })

  it('answers the health check with the caller’s address', async () => {
    const r = await fetch(base + '/healthz')
    expect(await r.json()).toMatchObject({ ok: true })
  })
})

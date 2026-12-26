// Server-side error report to Sentry without the SDK (one small POST, the browser DSN works): the cron has
// no user to see a failure, so a refused mail or an unreadable Drive must reach Sentry. Only the stage and the
// error's class name are sent, never a message, a team, an address or a name. Never throws.

const DSN = /^https:\/\/([^@/]+)@([^/]+)\/(\d+)$/

export async function reportError(stage: string, e: unknown, fetcher: typeof fetch = fetch): Promise<boolean> {
  const name = e instanceof Error ? e.name : 'Unknown'
  console.error('morning-report failed', stage, name)
  const m = DSN.exec((process.env.SENTRY_DSN ?? process.env.VITE_SENTRY_DSN ?? '').trim())
  if (!m) return false
  try {
    const [, key, host, project] = m
    const id = crypto.randomUUID().replaceAll('-', '')
    const event = { event_id: id, timestamp: Date.now() / 1000, level: 'error', platform: 'node', logger: 'morning-report', message: `morning-report ${stage}: ${name}`, tags: { job: 'morning-report', stage } }
    const body = `${JSON.stringify({ event_id: id, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`
    const res = await fetcher(`https://${host}/api/${project}/envelope/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${key}, sentry_client=masha-cron/1` },
      body,
      signal: AbortSignal.timeout(4000),
    })
    return res.ok
  } catch {
    return false
  }
}

import { Drive, teamToken } from '../drive.js'
import { readEnv, type Env } from '../env.js'
import { sendFeedback } from '../feedback.js'
import { clientIp, guarded, json } from '../http.js'
import { cronAuthorized, runMorningReport, type Io, type TeamData } from '../morningReport.js'
import { overLimit } from '../rate.js'
import { kv } from '../kv.js'
import { reportError } from '../serverErrors.js'
import { listTeams, ROOT } from '../team.js'
import { certExpiryOn } from '../v1/features.js'
import { normalizeWorker } from '../v1/normalize.js'
import * as store from '../v1/store.js'

// GET /api/morning-report: the automatic trigger. Vercel's cron (vercel.json "crons") calls it once each
// morning with `Authorization: Bearer <CRON_SECRET>`; nobody else can: no secret set = refused, a wrong one
// is counted per address. For every team that turned the daily report on (settings.json, off by default) it
// emails the report to the team's owner (api/_lib/morningReport.ts). No model, no Anthropic key.

function liveIo(env: Env, apiKey: string): Io {
  return {
    teams: async () => [{ id: ROOT, to: env.ownerEmail }, ...(await listTeams(env)).map((t) => ({ id: t.id, to: t.owner }))],
    async load(team, today): Promise<TeamData | null> {
      const t = await teamToken(env, team.id)
      if (!('token' in t)) return null
      const drive = new Drive(t.token)
      const after = new Date(`${today}T00:00:00Z`)
      after.setUTCDate(after.getUTCDate() + 2)
      const [settings, workers, certs, kinds, shifts] = await Promise.all([
        drive.read<unknown>('settings.json'),
        store.readList(drive, store.FILES.workers),
        store.readList(drive, store.FILES.certifications),
        store.readList(drive, store.FILES.shiftKinds),
        store.shiftsBetween(drive, today, after.toISOString().slice(0, 10)),
      ])
      return {
        settings: settings.data,
        workers: workers.list.map(normalizeWorker),
        certifications: certs.list.filter((c) => typeof c.id === 'string' && typeof c.name === 'string' && c.id !== 'general').map((c) => ({ id: c.id as string, name: c.name as string, noExpiry: c.noExpiry === true })),
        shifts,
        lodgingKindIds: kinds.list.filter((k) => k.thenJob === true && typeof k.id === 'string').map((k) => k.id as string),
        certExpiry: certExpiryOn(settings.data),
      }
    },
    claim: (key, seconds) => kv.claim(env, key, seconds),
    release: async (key) => void (await kv.del(env, key)),
    send: (mail) => sendFeedback(apiKey, mail),
    fail: async (stage, e) => void (await reportError(stage, e)),
  }
}

export const GET = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  const secret = (process.env.CRON_SECRET ?? '').trim()
  if (!secret) return json({ reason: 'no-secret' }, 503)
  if (!(await cronAuthorized(req, secret))) {
    const tooMany = await overLimit(env, 'cronBad', clientIp(req))
    return json({ reason: tooMany ? 'too-many' : 'unauthorized' }, tooMany ? 429 : 401)
  }
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim()
  if (!apiKey) return json({ reason: 'no-key' }, 503)
  const from = (process.env.FEEDBACK_FROM ?? '').trim() || 'SmartShift <onboarding@resend.dev>'
  return json(await runMorningReport(from, new Date(), liveIo(env, apiKey)))
})

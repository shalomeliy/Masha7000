import { readEnv } from '../env.js'
import { sendFeedback } from '../feedback.js'
import { clientIp, guarded, json, readJson, sameOrigin } from '../http.js'
import { overLimit } from '../rate.js'
import { isOwner, requireManager } from '../session.js'
import { addRequest, markRequest, marksOf, newRequest, readRequests, requestText, settingsMailTo, settingsRequestMail } from '../settingsRequests.js'

// Requests for a change in the Settings screen.
// GET /api/settings-requests: the owner of the app gets every request (with who sent it); any other signed-in
//   manager gets only their own, without their address.
// POST { text }: a new request, stored and emailed to the app's maker (best effort: it is kept even if the mail fails).
// POST { id, received?, decision?, inWork? }: the app's owner marks a request.

export const GET = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (await overLimit(env, 'feedbackRead', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  const all = await readRequests(env)
  const owner = gate.team.isRoot && isOwner(env, gate.session.email)
  if (owner) return json({ owner: true, items: all })
  return json({ owner: false, items: all.filter((r) => r.email === gate.session.email).map(({ email: _email, ...rest }) => rest) })
})

export const POST = guarded(async (req: Request) => {
  const env = readEnv()
  if (!env) return json({ reason: 'not-configured' }, 503)
  if (!sameOrigin(req, env.appOrigin)) return json({ reason: 'bad-origin' }, 403)
  if (await overLimit(env, 'feedbackIp', clientIp(req))) return json({ reason: 'too-many' }, 429)
  const gate = await requireManager(env, req)
  if ('refuse' in gate) return gate.refuse
  const body = await readJson(req, 20_000)

  if (typeof body?.id === 'string') {
    if (!gate.team.isRoot || !isOwner(env, gate.session.email)) return json({ reason: 'not-owner' }, 403)
    const marks = marksOf(body)
    if (!marks) return json({ reason: 'bad-body' }, 400)
    const item = await markRequest(env, body.id, marks)
    return item ? json({ ok: true, item }) : json({ reason: 'not-found' }, 404)
  }

  if (await overLimit(env, 'feedbackEmail', gate.session.email)) return json({ reason: 'too-many' }, 429)
  const text = requestText(body?.text)
  if (!text) return json({ reason: 'bad-body' }, 400)
  const item = newRequest(gate.session.email, text)
  await addRequest(env, item)
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim()
  const from = (process.env.FEEDBACK_FROM ?? '').trim() || 'SmartShift <onboarding@resend.dev>'
  const mailed = apiKey ? await sendFeedback(apiKey, settingsRequestMail(item, settingsMailTo(), from)) : false
  const { email: _email, ...mine } = item
  return json({ ok: true, mailed, item: mine })
})

import type { Env } from './env.js'
import { KEYS, kv } from './kv.js'

// Fixed-window counters in the store: at most `max` tries per `windowSeconds` for one bucket and one
// caller (an address or an email). Slows down guessing a two-step code, flooding the public workers'
// form, or hammering sign-in.

export interface Limit {
  max: number
  windowSeconds: number
}

export const LIMITS = {
  signIn: { max: 30, windowSeconds: 600 },
  token: { max: 300, windowSeconds: 600 },
  owner: { max: 120, windowSeconds: 600 },
  mfaIp: { max: 30, windowSeconds: 900 },
  mfaEmail: { max: 8, windowSeconds: 900 },
  mfaEmailDay: { max: 30, windowSeconds: 86_400 },
  joinRead: { max: 120, windowSeconds: 600 },
  joinSubmit: { max: 15, windowSeconds: 3600 },
  joinManage: { max: 200, windowSeconds: 600 },
  consRead: { max: 300, windowSeconds: 600 }, // a whole team on one office Wi-Fi opens it
  consSubmit: { max: 60, windowSeconds: 3600 },
  consManage: { max: 300, windowSeconds: 600 },
  calRead: { max: 300, windowSeconds: 600 }, // the public calendar page
  calSubmit: { max: 20, windowSeconds: 3600 }, // a phone number tried against the workers
  calFeed: { max: 120, windowSeconds: 600 }, // calendar apps polling (a whole crew on one Wi-Fi)
  calManage: { max: 200, windowSeconds: 600 },
  wRead: { max: 120, windowSeconds: 600 }, // the portal's names list, per link and address
  wClaim: { max: 20, windowSeconds: 3600 }, // picking a name, per address
  wClaimName: { max: 3, windowSeconds: 3600 }, // new-device requests for one name
  wMe: { max: 600, windowSeconds: 600 }, // a worker's own pages
  wManage: { max: 300, windowSeconds: 600 },
  assistant: { max: 60, windowSeconds: 600 },
  tts: { max: 300, windowSeconds: 600 }, // one sentence per request
  stt: { max: 60, windowSeconds: 600 }, // one recording per request
  'stt-warm': { max: 30, windowSeconds: 600 }, // the phone's "about to listen" ping
  // Paid services, per signed-in person (the buckets above are per address, which a person can change).
  assistantUser: { max: 60, windowSeconds: 600 },
  ttsUser: { max: 300, windowSeconds: 600 },
  sttUser: { max: 60, windowSeconds: 600 },
  feedbackIp: { max: 30, windowSeconds: 3600 },
  claudeLog: { max: 300, windowSeconds: 600 },
  feedbackEmail: { max: 10, windowSeconds: 3600 },
  feedbackRead: { max: 120, windowSeconds: 600 }, // the urgent-fault WhatsApp number (GET /api/feedback)
  logout: { max: 60, windowSeconds: 600 }, // signing out, and deleting an account
  apiKey: { max: 60, windowSeconds: 60 }, // one outside API key
  apiTeam: { max: 300, windowSeconds: 60 }, // all the outside API keys of one team together
  apiBadKey: { max: 30, windowSeconds: 600 }, // wrong keys from one address
  apiKeysManage: { max: 120, windowSeconds: 600 },
  accessIp: { max: 20, windowSeconds: 3600 }, // the public access request
  accessEmail: { max: 3, windowSeconds: 86_400 },
  cronBad: { max: 10, windowSeconds: 600 }, // wrong secrets on the morning-report cron URL, per address
  alertType: { max: 1, windowSeconds: 900 }, // one security-alert mail per event type
  alertDay: { max: 20, windowSeconds: 86_400 }, // and 20 a day in all
} satisfies Record<string, Limit>

/** Counts this try; true when the caller is over the limit. */
export async function overLimit(env: Env, bucket: keyof typeof LIMITS, id: string): Promise<boolean> {
  const { max, windowSeconds } = LIMITS[bucket]
  // The window's number is in the key, so a counter that somehow kept no expiry stops counting anyway.
  const window = Math.floor(Date.now() / 1000 / windowSeconds)
  const key = KEYS.rate(bucket, `${id.toLowerCase().slice(0, 200)}:${window}`)
  const n = await kv.incr(env, key, windowSeconds + 60)
  return n > max
}

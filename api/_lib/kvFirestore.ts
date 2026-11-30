import { createHash, randomBytes } from 'node:crypto'
import type { Firestore } from '@google-cloud/firestore'

// The server's small store on Firestore in Tel Aviv (me-west1), with the same operations as Upstash (kv.ts).
// Proven in spikes/firestore-kv (docs/spikes/firestore-kv.md, GO 2026-11-30). Shape:
//   kv/{key}                     strings and counters: { v, exp }
//   kv/{key}/m/{sha256(member)}  one doc per set member: { v }   (a set can grow past Firestore's 1 MB doc limit)
//   kv/{key}/l/{reverse-time id} one doc per list item: { v }    (the security log keeps 1000 sealed items)
// Expiry is checked here: Firestore's own TTL policy on `exp` only cleans up, up to 24 hours late.
// Set members and list items carry no expiry (no set or list of the app expires).
// Loaded only when KV_BACKEND=firestore, so the Vercel functions never load the Firestore library.

type FS = typeof import('@google-cloud/firestore')

const dbs = new Map<string, Promise<{ db: Firestore; fs: FS }>>()
function open(databaseId: string) {
  let p = dbs.get(databaseId)
  if (!p) {
    // The name is in a variable so Vercel's bundler does not pack the Firestore library into its functions.
    const lib = '@google-cloud/firestore'
    p = (import(lib) as Promise<FS>).then((fs) => ({ fs, db: new fs.Firestore({ databaseId, ignoreUndefinedProperties: true }) }))
    p.catch(() => dbs.delete(databaseId))
    dbs.set(databaseId, p)
  }
  return p
}

const ALREADY_EXISTS = 6
const memberId = (v: string) => createHash('sha256').update(v).digest('hex')
/** A Date, so Firestore stores a Timestamp: its TTL policy (collection group `kv`, field `exp`) only reads Timestamps. */
const expOf = (sec?: number) => (sec ? new Date(Date.now() + sec * 1000) : null)
const isLive = (s: { exists: boolean; get(f: string): unknown }) => {
  if (!s.exists) return false
  const exp = s.get('exp') as { toMillis(): number } | null | undefined
  return !(exp && exp.toMillis() <= Date.now())
}
/** Newest first by document id: a smaller number for a later push (microseconds, always rising in this
 *  process, so pushes in the same millisecond keep their order), then a random tail against other servers. */
let lastMicros = 0
const listId = () => {
  lastMicros = Math.max(Date.now() * 1000, lastMicros + 1)
  return `${String(9e15 - lastMicros).padStart(16, '0')}-${randomBytes(4).toString('hex')}`
}

export function firestoreKv(databaseId: string) {
  const ref = async (key: string) => {
    const { db } = await open(databaseId)
    return db.collection('kv').doc(encodeURIComponent(key))
  }

  async function deleteAll(col: FirebaseFirestore.CollectionReference) {
    for (;;) {
      const snap = await col.limit(400).get()
      if (snap.empty) return
      const batch = col.firestore.batch()
      snap.docs.forEach((d) => batch.delete(d.ref))
      await batch.commit()
    }
  }

  /** SET NX EX. create() fails if the doc is there, with no lock; only an expired leftover takes a transaction. */
  async function createOnce(key: string, value: string, exSeconds: number): Promise<'OK' | null> {
    const r = await ref(key)
    try {
      await r.create({ v: value, exp: expOf(exSeconds) })
      return 'OK'
    } catch (e) {
      if ((e as { code?: number }).code !== ALREADY_EXISTS) throw e
    }
    return r.firestore.runTransaction(async (t) => {
      if (isLive(await t.get(r))) return null
      t.set(r, { v: value, exp: expOf(exSeconds) })
      return 'OK' as const
    })
  }

  const api = {
    get: async (key: string) => {
      const s = await (await ref(key)).get()
      return isLive(s) ? String(s.get('v')) : null
    },
    set: async (key: string, value: string, exSeconds?: number) => {
      await (await ref(key)).set({ v: value, exp: expOf(exSeconds) })
    },
    del: async (...keys: string[]) => {
      for (const k of keys) {
        const r = await ref(k)
        await deleteAll(r.collection('m'))
        await deleteAll(r.collection('l'))
        await r.delete()
      }
    },
    members: async (key: string) => (await (await ref(key)).collection('m').get()).docs.map((d) => String(d.get('v'))),
    isMember: async (key: string, value: string) => (await (await ref(key)).collection('m').doc(memberId(value)).get()).exists,
    add: async (key: string, value: string) => {
      await (await ref(key)).collection('m').doc(memberId(value)).set({ v: value })
    },
    remove: async (key: string, value: string) => {
      await (await ref(key)).collection('m').doc(memberId(value)).delete()
    },
    claim: async (key: string, exSeconds: number) => (await createOnce(key, '1', exSeconds)) === 'OK',
    setNew: (key: string, value: string, exSeconds: number) => createOnce(key, value, exSeconds),
    /** Atomic add with no lock. Every counter of the app has its time window in the key, so the expiry is
     *  written with the add and an old key is never reused. The value read back may already include a
     *  parallel add: a limit is reached early, never late. */
    incrBy: async (key: string, by: number, exSeconds?: number) => {
      const { fs } = await open(databaseId)
      const r = await ref(key)
      await r.set({ v: fs.FieldValue.increment(Math.round(by)), ...(exSeconds ? { exp: expOf(exSeconds) } : {}) }, { merge: true })
      return Number((await r.get()).get('v'))
    },
    expire: async (key: string, seconds: number) => {
      const r = await ref(key)
      if ((await r.get()).exists) await r.set({ exp: expOf(seconds) }, { merge: true })
    },
    /** LPUSH + LTRIM: newest first, keeps `keep`. Trims only when 10% over, so most pushes are one write. */
    pushKeep: async (key: string, value: string, keep: number) => {
      const { fs } = await open(databaseId)
      const col = (await ref(key)).collection('l')
      await col.doc(listId()).set({ v: value })
      const count = (await col.count().get()).data().count
      if (count > Math.ceil(keep * 1.1)) {
        const extra = await col.orderBy(fs.FieldPath.documentId()).offset(keep).get()
        const batch = col.firestore.batch()
        extra.docs.forEach((d) => batch.delete(d.ref))
        await batch.commit()
      }
    },
    list: async (key: string, count: number) => {
      const { fs } = await open(databaseId)
      const snap = await (await ref(key)).collection('l').orderBy(fs.FieldPath.documentId()).limit(count).get()
      return snap.docs.map((d) => String(d.get('v')))
    },
  }
  return api
}

export type FirestoreKv = ReturnType<typeof firestoreKv>

// Spike (throwaway): the app's small store (api/_lib/kv.ts) on Firestore in Tel Aviv (me-west1),
// with the same operations. Shape:
//   kv/{key}                     strings and counters: { v, exp }
//   kv/{key}/m/{sha256(member)}  one doc per set member: { v }   (a set can grow past Firestore's 1 MB doc limit)
//   kv/{key}/l/{time-id}         one doc per list item: { v }    (the security log keeps 1000 sealed items)
// Expiry is checked here, because Firestore's own TTL deletes up to 24 hours late.
import { createHash, randomBytes } from 'node:crypto'
import { FieldPath, FieldValue, Firestore } from '@google-cloud/firestore'

export function makeKv(databaseId) {
  const db = new Firestore({ databaseId })
  const ref = (key) => db.collection('kv').doc(encodeURIComponent(key))
  const live = (snap, now = Date.now()) => snap.exists && !(snap.get('exp') && snap.get('exp') <= now)
  const expOf = (sec) => (sec ? Date.now() + sec * 1000 : null)
  const memberId = (v) => createHash('sha256').update(v).digest('hex')

  async function deleteAll(col) {
    for (;;) {
      const snap = await col.limit(400).get()
      if (snap.empty) return
      const batch = db.batch()
      snap.docs.forEach((d) => batch.delete(d.ref))
      await batch.commit()
    }
  }

  async function createOnce(key, value, exSeconds) {
    try {
      await ref(key).create({ v: value, exp: expOf(exSeconds) })
      return 'OK'
    } catch (e) {
      if (e.code !== 6) throw e // 6 = ALREADY_EXISTS
    }
    return db.runTransaction(async (t) => {
      const s = await t.get(ref(key))
      if (live(s)) return null
      t.set(ref(key), { v: value, exp: expOf(exSeconds) })
      return 'OK'
    })
  }

  const kv = {
    get: async (key) => {
      const s = await ref(key).get()
      return live(s) ? String(s.get('v')) : null
    },
    set: (key, value, exSeconds) => ref(key).set({ v: value, exp: expOf(exSeconds) }),
    del: async (...keys) => {
      for (const k of keys) {
        await deleteAll(ref(k).collection('m'))
        await deleteAll(ref(k).collection('l'))
        await ref(k).delete()
      }
    },
    members: async (key) => (await ref(key).collection('m').get()).docs.map((d) => d.get('v')),
    isMember: async (key, value) => (await ref(key).collection('m').doc(memberId(value)).get()).exists,
    add: (key, value) => ref(key).collection('m').doc(memberId(value)).set({ v: value }),
    remove: (key, value) => ref(key).collection('m').doc(memberId(value)).delete(),
    /** SET NX EX: true only for the one caller that got it. create() fails if the doc is there, with no
     *  transaction lock; only an expired leftover goes through a transaction (rare). */
    claim: async (key, exSeconds) => (await createOnce(key, '1', exSeconds)) === 'OK',
    setNew: (key, value, exSeconds) => createOnce(key, value, exSeconds),
    /** Atomic add with no lock (hot counters). Every counter of the app has its time window in the key
     *  (rate.ts, budget, stt, tts), so the expiry is written with the add and an old key is never reused.
     *  The value read back may already include a parallel add: a limit is reached early, never late. */
    incrBy: async (key, by, exSeconds) => {
      await ref(key).set({ v: FieldValue.increment(Math.round(by)), ...(exSeconds ? { exp: expOf(exSeconds) } : {}) }, { merge: true })
      return Number((await ref(key).get()).get('v'))
    },
    incr: (key, exSeconds) => kv.incrBy(key, 1, exSeconds),
    expire: (key, seconds) => ref(key).set({ exp: expOf(seconds) }, { merge: true }),
    /** LPUSH + LTRIM: newest first, keeps `keep`. Trims only when over by 10%, so a push is one write most of the time. */
    pushKeep: async (key, value, keep) => {
      const id = `${String(9e15 - Date.now() * 1000).padStart(16, '0')}-${randomBytes(4).toString('hex')}`
      const col = ref(key).collection('l')
      await col.doc(id).set({ v: value })
      const count = (await col.count().get()).data().count
      if (count > keep * 1.1) {
        const extra = await col.orderBy(FieldPath.documentId()).offset(keep).get()
        const batch = db.batch()
        extra.docs.forEach((d) => batch.delete(d.ref))
        await batch.commit()
      }
    },
    list: async (key, count) =>
      (await ref(key).collection('l').orderBy(FieldPath.documentId()).limit(count).get()).docs.map((d) => d.get('v')),
  }
  return kv
}

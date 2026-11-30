# Spike: the server's small store on Firestore in Tel Aviv (stage 3)

2026-11-30. Code: `spikes/firestore-kv/`. Plan: `docs/specs/israel-hosting-migration-PLAN.md`, stage 3.

## The riskiest assumption

`api/_lib/kv.ts` (Upstash Redis today) can move to Firestore `me-west1` with the same operations,
correct under races (2FA one-time codes, rate limits) and fast enough from Cloud Run in Tel Aviv.

## How it is built (what the real port will copy)

- Strings and counters: one doc `kv/{key}` = `{ v, exp }`. Expiry checked in code (Firestore TTL is up to 24h late).
- Sets: one doc per member under `kv/{key}/m/{sha256}`. A set (sealed form answers) can grow past the 1 MB doc limit.
- Lists (`pushKeep`): one doc per item under `kv/{key}/l/{reverse-time id}`, newest first; trimmed when 10% over `keep`.
- `claim` / `setNew`: `create()` (fails if the doc exists, no lock); only an expired leftover goes through a transaction.
- `incr` / `incrBy`: `FieldValue.increment` with no lock, expiry written with the add.

## Findings so far

1. **Local emulator: all 16 checks pass** (get/set, expiry, sets, 20-way claim race has exactly one winner,
   30 parallel increments = 30, rate limit reached, lists newest-first and trimmed, a 90 KB audio value).
2. **Changed on the way:** the first version used a transaction for `claim` and `incr`. Under 20-30 parallel
   calls on one key the emulator failed with "Transaction lock timeout". Fixed with `create()` and
   `increment()`. Cost of the fix: `incr` can no longer restart an expired key, so the port passes the
   window's expiry into `incr` (rate.ts, budget, stt, tts already put the time window in the key).
3. Emulator timings mean nothing for production. The real numbers come from Cloud Run in `me-west1`.

## The real run in Tel Aviv (2026-11-30, Cloud Run me-west1 -> Firestore me-west1)

All 16 checks pass, twice. Milliseconds, run 2 (run 1, with the wake-up, was the same except two slow outliers):

| op | p50 | p95 | max |
|---|---|---|---|
| get | 13 | 17 | 20 |
| get (missing) | 12 | 15 | 16 |
| set | 17 | 19 | 20 |
| isMember | 12 | 16 | 17 |
| claim | 17 | 20 | 20 |
| incr | 31 | 36 | 37 |
| pushKeep (keep 1000) | 34 | 48 | 48 |
| list 50 | 19 | 28 | 28 |

1100 writes of ~600 bytes, 110 at a time: 1.7 s. The named database came up with `freeTier: true`.

## How it was run

`deploy.sh` (separate test database `kv-spike`, private Cloud Run service), `test.sh`, then `cleanup.sh`.

Target for GO: every check passes in Tel Aviv, and `get` p50 under 20 ms, `claim`/`incr` p50 under 40 ms
(Upstash from Vercel today is a cross-region call, so this should be the same or faster).

## Verdict: GO

Every target met (`get` 13 ms < 20, `claim` 17 and `incr` 31 < 40). For the port: `incr` reads back after the add
(two calls, 31 ms); `pushKeep` counts on every push (34 ms) and could count only every few pushes if it matters.
Next: `architecture-plan` for stage 3, after the owner's go. Clean up with `cleanup.sh`.

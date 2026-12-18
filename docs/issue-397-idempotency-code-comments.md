# Issue #397 — Document idempotency behavior in code comments

**GitHub:** [#397](https://github.com/anitajordan22244-afk/zentrixpay/issues/397)  
**Area:** `server/src/lib/idempotency.ts`, `server/src/routes/apis.ts`  
**Difficulty:** Easy  
**Labels:** `area: server`, `type: docs`, `difficulty: easy`  
**Assignee:** @jattautimothy-droid  
**Due:** December 23, 2026

---

## Summary

The server implements three distinct idempotency mechanisms, but only one of them (`server/src/lib/idempotency.ts`) carries explanatory comments. The largest and most subtle piece — the `proxyIdempotency` middleware in `server/src/routes/apis.ts` (~110 lines, zero comments) — documents nothing about its claim/replay/release lifecycle or its `res.locals` contract with the proxy handler. This task adds code comments so a reader can understand each mechanism without reverse-engineering it from the tests.

This is a comments-only change: no behavior, signatures, or exports change.

---

## Background

### The three idempotency surfaces

| Surface | Files | Purpose |
|---|---|---|
| Publish idempotency (#114) | `server/src/lib/idempotency.ts` (top half) | `Idempotency-Key` on publisher mutations: first completed result is remembered per publisher, retries replay it. Backed by `TtlCache` with `IDEMPOTENCY_TTL_MS`. Already commented. |
| Paid-proxy replay | `server/src/lib/idempotency.ts` (bottom half), `server/src/routes/apis.ts`, `server/src/db/schema.ts` | A caller retrying a **paid** call after a network error must not pay twice. First charged response is stored per `(apiId, payer wallet, key)` and replayed without touching the paywall. **Not commented at the middleware layer.** |
| Signature binding | `server/src/utils/requestSignature.ts`, `server/src/middleware/requestSignatureAuth.ts` | When present, `Idempotency-Key` is folded into the HMAC canonical string, so a replayed mutation with a different key yields a different signature. Documented in `docs/request-signature.md` but not at the code site. |

Related, already-commented code that the new comments should cross-reference rather than duplicate: the api-call recorder's idempotent insert (`server/src/services/apiCallRecorder.ts`, #134) and the retention worker's idempotent deletes (`server/src/workers/apiCallRetentionWorker.ts`, #144).

### The proxy replay lifecycle (what the middleware does)

Verified against `server/src/routes/apis.ts`:

1. **Opt-in.** No `Idempotency-Key` header → `next()`, nothing is stored. Keys longer than 255 chars → `400`. Streaming APIs → `409` (bodies cannot be buffered for replay).
2. **Payer required.** Replay is keyed by the paying wallet; without a signed payment header the middleware passes through, so unpaid 402 cycles are never recorded.
3. **Key and fingerprint.** The store key is `{apiId, payer, key}`. The request fingerprint is `sha256(method ‖ originalUrl ‖ raw body)`; the payment hash pins the exact `X-Payment` header that paid.
4. **Replay.** An existing completed record with a matching fingerprint and payment hash is re-served byte-for-byte (status, headers, body) with `Idempotent-Replayed: true` — no upstream call, no charge.
5. **Conflicts (409).** Fingerprint mismatch (same key, different request), record still `in_progress`, a different payment hash, or a response that was too large to cache.
6. **Claim → complete → release.** `store.claim()` inserts an `in_progress` row (unique on `(api_id, payer, idempotency_key)` — the row *is* the lock). The buffered proxy handler later calls the `res.locals.completeProxyIdempotency` callback **only when the upstream answered `< 400`**, caching the body only up to `PROXY_IDEMPOTENCY_MAX_BODY_BYTES`. On `finish`, if the claim was not preserved by a completion, the claim row is deleted so an uncharged call never poisons the key.

### Middleware ordering (why replay skips the paywall)

In the `router.all("/api/:id{/*path}", …)` chain, `proxyIdempotency` runs **after** `checkPayerAccess` and **before** `spendSignedApiCredit` / `apiPaywall`. A replayed response therefore never reaches the payment middleware. This ordering invariant is load-bearing and deserves a comment at the chain.

---

## Comments to add

### 1. `server/src/routes/apis.ts` — `proxyIdempotency` middleware

Add a block comment above the function, modeled on the file's existing `// Issue #NN: …` style:

```ts
// Idempotency-Key replay for paid proxy calls. Opt-in per request: without the
// header nothing is recorded. Scope is (API, payer wallet, key), so the same
// key string used against another API or by another wallet never collides.
//
// Request identity is the sha256 of (method, originalUrl, raw body) and the
// payment identity is the hash of the X-Payment header that paid. A completed
// record matching both is replayed verbatim with `Idempotent-Replayed: true`
// — no upstream call and no second charge. Anything else is a 409: key reused
// for a different request, claim still in progress, a different payment, or a
// response that exceeded PROXY_IDEMPOTENCY_MAX_BODY_BYTES and was not cached.
//
// Lifecycle: claim() inserts the in_progress row (its unique index is the
// lock), completeProxyIdempotency() — invoked by the buffered handler only for
// chargeable (< 400) responses — stores the result, and the finish listener
// deletes the claim when no completion preserved it, so uncharged calls never
// poison the key. Streaming APIs are rejected outright because their bodies
// cannot be buffered for replay.
```

Inline comments at the non-obvious branches:

- Above the `paymentHeader`/`payerFromPayment` guard: why an unsigned request passes through instead of being claimed.
- Inside `replayOrConflict`: one line per 409 branch naming which condition produced it.
- At `res.setHeader("Idempotent-Replayed", "true")`: note this header is declared in `server/src/openapi.ts` (`IdempotentReplayed` response header) alongside the `409 IdempotencyConflict` / `422 IdempotencyMismatch` responses.
- At the `res.once("finish", …)` listener: explain `preserveProxyIdempotencyClaim` — set to `true` by a completion so the release path does not delete the record that was just completed.

### 2. `server/src/routes/apis.ts` — the `res.locals` contract

Comment the three fields where they are produced/consumed (buffered handler, ~`res.locals.proxyResponse`):

```ts
// Proxy-handler / idempotency contract carried on res.locals:
//   proxyResponse                — the buffered upstream response, kept so the
//                                 idempotency layer can cache it once charged.
//   completeProxyIdempotency     — set by proxyIdempotency when a key was
//                                 claimed; called once, only for < 400
//                                 responses (the only ones that are charged).
//   preserveProxyIdempotencyClaim— flipped to true by that call so the finish
//                                 listener keeps the completed record.
```

### 3. `server/src/routes/apis.ts` — middleware chain

One comment line above `proxyIdempotency` in the `router.all` argument list stating that it must stay after payer access checks and before `spendSignedApiCredit`/`apiPaywall`, because replays must bypass payment entirely.

### 4. `server/src/lib/idempotency.ts` — store interface and implementations

The file header comments are good; extend them to the parts that have none:

- `ProxyIdempotencyStore`: document the method contract — `claim` returns `false` when the key is live (concurrent request loses), `complete` throws unless the key is `in_progress` (double-complete is a programming error), `delete` only removes `in_progress` rows so a completed record survives until TTL.
- `MemoryProxyIdempotencyStore`: note it is the `NODE_ENV === "test"` store, its injectable clock, its TTL sweep inside `claim`, and the `PROXY_IDEMPOTENCY_MAX_ENTRIES` oldest-entry eviction (test-store bound only).
- `PostgresProxyIdempotencyStore`: note `onConflictDoNothing` on the unique `(api_id, payer, idempotency_key)` index makes `claim` race-safe across replicas, expired-row cleanup happens before insert, and `complete`'s `WHERE state = 'in_progress'` guard is what makes a repeated completion throw.
- `getProxyIdempotencyStore`: state the test/production store switch and why it is a process-wide singleton.

### 5. `server/src/db/schema.ts` — `proxy_idempotency` table

Comment above the `pgTable` call: the unique index doubles as the distributed claim lock; `state` alternates `in_progress`/`completed` (check-constrained); `response.body` is base64 in jsonb; `expires_at` drives both the read-side TTL check and the write-side cleanup; rows cascade-delete with their API.

### 6. `server/src/middleware/requestSignatureAuth.ts`

One comment where the `idempotency-key` header is read, stating that it is included in the HMAC canonical string (see `server/src/utils/requestSignature.ts` and `docs/request-signature.md`) so a mutation retried under a different key must be re-signed.

---

## Implementation notes

- **Comment style.** Match the file's prevailing style: `//` block comments above the symbol, issue references where the behavior originates (#114 publish store, #397 this pass). No `/** */` on non-exported middleware internals unless the file already does so.
- **Do not restate config docs.** Env knobs (`PROXY_IDEMPOTENCY_*`, `IDEMPOTENCY_TTL_MS`) should be named, with a pointer to `docs/server-env.md`, not re-explained.
- **No code changes.** If a comment reveals a genuine bug, do not fix it in this PR — file it as an issue and note it in the PR description.
- **Verification.** Comments must survive linting (no overlong lines per Prettier) and not alter formatting checks: run `pnpm exec prettier --check server/src/routes/apis.ts server/src/lib/idempotency.ts server/src/db/schema.ts server/src/middleware/requestSignatureAuth.ts`.

---

## Files touched

| File | Change |
|---|---|
| `server/src/routes/apis.ts` | Header comment on `proxyIdempotency`, inline branch comments, `res.locals` contract comment, chain-order comment |
| `server/src/lib/idempotency.ts` | Doc comments on `ProxyIdempotencyStore`, both store implementations, and the store getter |
| `server/src/db/schema.ts` | Comment above the `proxy_idempotency` table |
| `server/src/middleware/requestSignatureAuth.ts` | Comment on the `Idempotency-Key` → canonical-string inclusion |

No production behavior changes.

---

## Acceptance criteria

- [ ] `proxyIdempotency` in `routes/apis.ts` has a block comment covering opt-in scope, fingerprint/payment-hash identity, replay vs. each 409 cause, and the claim/complete/release lifecycle.
- [ ] The `res.locals` fields (`proxyResponse`, `completeProxyIdempotency`, `preserveProxyIdempotencyClaim`) are documented at their contract site.
- [ ] The middleware-order invariant (replay before payment middleware) is called out where the chain is assembled.
- [ ] `ProxyIdempotencyStore` methods and both implementations carry contract comments, including the Postgres race-safety of `claim` and the `state = 'in_progress'` guard in `complete`.
- [ ] The `proxy_idempotency` table's unique-index-as-lock and TTL roles are commented in `db/schema.ts`.
- [ ] The signature-binding of `Idempotency-Key` is commented at `requestSignatureAuth.ts`.
- [ ] `pnpm --filter @zentrixpay/server test` and `pnpm --filter @zentrixpay/server typecheck` still pass (comments only).

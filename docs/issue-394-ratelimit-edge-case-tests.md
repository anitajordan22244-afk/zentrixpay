# Issue #394 — Add tests for middleware/rateLimit edge cases

**GitHub:** [#394](https://github.com/anitajordan22244-afk/zentrixpay/issues/394)  
**Area:** `server/src/middleware/rateLimit.ts`  
**Test file:** `server/src/middleware/rateLimit.test.ts`  
**Difficulty:** Medium  
**Labels:** `area: server`, `type: test`, `difficulty: medium`  
**Assignee:** @joshfatoye0011-bit  
**Due:** December 23, 2026

---

## Summary

The existing `rateLimit.test.ts` covers the happy path (allow under limit, block at capacity, wallet skip, canonical 429 shape). Three families of edge cases are not yet tested:

1. **Window reset** — a window that filled up should allow new requests once the window elapses.
2. **Burst / boundary math** — the sliding window counter must behave exactly at the configured `max` boundary, not off-by-one.
3. **Trusted-proxy IP extraction** — `clientIp()` prefers `req.ip` (Express trusted-proxy value) over `req.socket.remoteAddress`; both paths need to be exercised, including the `"unknown"` fallback when neither is set.

---

## Background

### How the rate limiter works

`createRateLimiter` in `rateLimit.ts` delegates counting to a `RateLimitStore` (injected). Each request:

1. Calls `store.consume(key, max, windowMs)`.
2. Gets back `{ allowed, limit, remaining, resetAt, retryAfterSeconds }`.
3. Writes `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers regardless of outcome.
4. If `!allowed`, writes `Retry-After` and returns `429`.
5. Otherwise calls `next()`.

The store used in tests is `MemorySlidingWindowStore`, which accepts an optional clock function so tests can advance time without real `setTimeout` calls.

### IP key generation

```ts
function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}
```

`req.ip` is populated by Express when `app.set("trust proxy", ...)` is configured; `req.socket.remoteAddress` is the raw TCP value. The fallback string `"unknown"` means all requests with no resolvable IP share one rate-limit key — worth testing to confirm they don't escape limiting.

---

## Cases to add

### 1. Window reset

```ts
it("allows requests again after the window elapses", async () => {
  // fill the window
  // advance clock past windowMs
  // confirm the next request is allowed with RateLimit-Remaining reset
});
```

Use the `MemorySlidingWindowStore(() => now)` pattern already established in the file, mutating `now`.

### 2. Exact boundary (max = N, N+1 blocked, N+2 also blocked)

```ts
it("blocks on the (max+1)th request within the window", async () => { ... });
it("continues blocking on subsequent requests in the same window", async () => { ... });
```

Confirm `RateLimit-Remaining` reaches `0` on the final allowed request, not before.

### 3. `RateLimit-Reset` header value

```ts
it("sets RateLimit-Reset to the epoch second when the window expires", async () => {
  // advance clock to a known value, run a request, assert Math.ceil(resetAt/1000)
});
```

### 4. `req.ip` takes priority over `req.socket.remoteAddress`

```ts
it("uses req.ip as the rate-limit key when both values are set", async () => {
  // two IPs, same socket address — verify they get separate buckets
});
```

### 5. `req.socket.remoteAddress` fallback when `req.ip` is absent

```ts
it("falls back to req.socket.remoteAddress when req.ip is falsy", async () => { ... });
```

### 6. `"unknown"` key when neither IP field is set

```ts
it("groups requests under key 'unknown' when no IP is resolvable", async () => {
  // fill the limit using req with no ip/socket values
  // next request (also no IP) should be blocked — same bucket
});
```

### 7. `skip` function short-circuits limiting

```ts
it("passes requests through without consuming a slot when skip() returns true", async () => { ... });
```

The `skip` option exists on `createRateLimiter` but is not directly tested.

### 8. Store failure falls open

```ts
it("calls next() without a 429 when the store throws", async () => {
  const brokenStore = { consume: vi.fn().mockRejectedValue(new Error("redis down")) };
  // limiter must call next(), not return 429
});
```

---

## Implementation notes

- **Clock injection.** `MemorySlidingWindowStore` accepts `() => now` as its first constructor argument. Mutate `now` with `now += windowMs` to simulate window expiry without awaiting real time.
- **Isolation.** Create a fresh `store` and `now = 0` in each `beforeEach` to prevent cross-test state leakage.
- **No new dependencies.** All helpers (`MemorySlidingWindowStore`, `mockRequest`, `mockResponse`) are already in scope.

---

## Files touched

| File | Change |
|---|---|
| `server/src/middleware/rateLimit.test.ts` | Add the cases listed above |

No production code changes are required.

---

## Acceptance criteria

- [ ] All existing tests continue to pass.
- [ ] New tests cover each numbered case above.
- [ ] `RateLimit-*` header values are asserted numerically, not just for existence.
- [ ] Window-reset test uses clock injection — no `setTimeout` or real async delays.
- [ ] `vitest run` exits `0` with no skipped tests.

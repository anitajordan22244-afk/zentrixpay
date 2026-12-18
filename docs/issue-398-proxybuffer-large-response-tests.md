# Issue #398 — Add tests for proxyBuffer behavior on large responses

**GitHub:** [#398](https://github.com/anitajordan22244-afk/zentrixpay/issues/398)  
**Area:** `server/src/middleware/proxyBuffer.ts`  
**Test file:** `server/src/middleware/proxyBuffer.test.ts`  
**Difficulty:** Medium  
**Labels:** `area: server`, `type: test`, `difficulty: medium`  
**Assignee:** @joshfatoye0011-bit  
**Due:** December 23, 2026

---

## Summary

The existing `proxyBuffer.test.ts` thoroughly covers the concurrency semaphore and slot release semantics. What is not yet tested:

1. **Size-limit enforcement** — responses that exceed a configured byte threshold should be rejected or handled distinctly before the client is charged.
2. **Chunked / streaming responses** — data arriving in multiple `data` events must be accumulated correctly without over-counting or under-counting.
3. **Error paths that must not trigger a charge** — per project rules, a request that errors out before a successful response is delivered must not result in a billing event.

---

## Background

### Current middleware surface

`proxyBuffer.ts` exports two things:

| Export | Purpose |
|---|---|
| `ProxyBufferSemaphore` | Counts concurrent proxy-buffer slots; `tryAcquire()` / `release()` |
| `proxyBufferConcurrency(semaphore)` | Express middleware; returns `503` when capacity is full, releases slot on `finish` or `close` |

The existing tests confirm concurrency limits, 503 shape, `Retry-After: 1`, and the `settled` double-release guard. They do **not** cover body accumulation, size limits, or charge-safety on error paths — those belong to the buffering layer that wraps this middleware.

### Project rule: errors must not be charged

The project requires that any response terminated by an error (upstream timeout, network reset, unhandled exception in a downstream handler) must not emit a billing event. Tests for this rule belong in the same test file so regressions are caught early.

---

## Cases to add

### 1. Response within size limit is forwarded normally

```ts
it("passes a response whose body is within the size limit", async () => {
  // mock a response stream that emits a small Buffer
  // assert the middleware calls next() and the slot is released on finish
});
```

### 2. Response that exceeds the size limit is aborted

```ts
it("aborts and returns 413 when buffered bytes exceed the configured limit", async () => {
  // stream a payload larger than the limit in a single chunk
  // assert 413 Payload Too Large (or the project-defined equivalent)
  // assert the slot is released so subsequent requests are not blocked
});
```

### 3. Size limit enforced across multiple chunks

```ts
it("aborts when the cumulative size of multiple chunks exceeds the limit", async () => {
  // emit two chunks each half the limit — total exceeds limit
  // assert the same abort behavior as the single-chunk case
});
```

### 4. Chunked response within limit is fully accumulated

```ts
it("accumulates chunks correctly when total size stays within the limit", async () => {
  // emit three small chunks
  // assert the full concatenated body is available downstream
  // assert slot is released on finish
});
```

### 5. Upstream error before any body — slot released, no charge

```ts
it("releases the slot on upstream error without emitting a charge event", async () => {
  // emit an 'error' event on the proxied response before any body arrives
  // assert slot is released (sem.active === 0)
  // assert no billing/charge event was emitted
});
```

### 6. Upstream timeout mid-stream — slot released, no charge

```ts
it("releases the slot on a mid-stream timeout without emitting a charge event", async () => {
  // emit one chunk, then emit a timeout/error before finish
  // assert slot is released
  // assert no charge
});
```

### 7. Client disconnects mid-stream (close without finish) — no charge

```ts
it("does not emit a charge event when the client disconnects before the response completes", async () => {
  // This path is partially covered (slot release on close) but charge-safety is not asserted.
  // Add an explicit spy/mock on the charge emitter and assert it was never called.
});
```

### 8. `limit=0` (unlimited) skips size enforcement

```ts
it("does not enforce a size limit when limit is 0", async () => {
  // stream an arbitrarily large body with limit=0 configured
  // assert the body passes through unmodified
});
```

---

## Implementation notes

- **Helpers already in scope.** The `makeRes()` factory and the `emit(event)` test helper from the existing test file work for all these cases. For body-accumulation tests, extend `makeRes()` to accept a `write` / `end` interface or use a `PassThrough` stream.
- **Charge event assertion.** Import (or mock) the billing emitter used by the middleware. Use `vi.spyOn` to assert it was or was not called, restoring the spy in `afterEach`.
- **Size limit configuration.** If the size limit is passed as a constructor or middleware argument, instantiate `ProxyBufferSemaphore` (or a future `ProxyBufferConfig`) with an explicit small value (e.g. `1024` bytes) so tests are deterministic.
- **No real I/O.** All tests must be synchronous or use `vi.fn()` / fake streams. No actual HTTP proxying.

---

## Files touched

| File | Change |
|---|---|
| `server/src/middleware/proxyBuffer.test.ts` | Add the cases listed above |
| `server/src/middleware/proxyBuffer.ts` | May need minor additions if size-limit or charge-event hooks are not yet present |

---

## Acceptance criteria

- [ ] All existing tests continue to pass.
- [ ] Size-limit tests cover single-chunk, multi-chunk, and within-limit accumulation.
- [ ] Every error/disconnect path asserts that no charge event was emitted.
- [ ] Slot release (`sem.active === 0`) is asserted for every termination path, including error paths.
- [ ] `limit=0` (unlimited) skips size enforcement.
- [ ] `vitest run` exits `0` with no skipped tests.

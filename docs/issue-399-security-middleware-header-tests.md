# Issue #399 — Add tests for security middleware headers

**GitHub:** [#399](https://github.com/anitajordan22244-afk/zentrixpay/issues/399)  
**Area:** `server/src/middleware/security.ts`  
**Test file:** `server/src/middleware/security.test.ts`  
**Difficulty:** Easy  
**Labels:** `area: server`, `type: test`, `difficulty: easy`  
**Assignee:** @joshfatoye0011-bit  
**Due:** December 23, 2026

---

## Summary

The existing `security.test.ts` has three tests covering the main JSON route, the `/docs` Swagger route, and cross-route consistency of `X-Content-Type-Options`. Several headers and CSP directives that `securityHeaders()` explicitly configures are not asserted anywhere. The task is to extend the test file to close those gaps.

---

## Background

### What `securityHeaders()` configures

`security.ts` calls `helmet()` with a customised CSP and two overrides:

| Setting | Value | Purpose |
|---|---|---|
| `contentSecurityPolicy.directives.defaultSrc` | `['self']` | Locks all fetch types to same origin by default |
| `scriptSrc` | `'self'`, `'unsafe-inline'`, `https://unpkg.com` | Allows Swagger UI bootstrap inline script and CDN bundle |
| `styleSrc` | `'self'`, `'unsafe-inline'`, `https://unpkg.com` | Allows Swagger inline styles and CDN stylesheet |
| `imgSrc` | `'self'`, `data:`, `https://unpkg.com` | Allows Swagger icon data URIs |
| `connectSrc` | `'self'` | Restricts XHR/fetch to same origin |
| `fontSrc` | `'self'`, `data:`, `https://unpkg.com` | Allows embedded fonts |
| `objectSrc` | `'none'` | Blocks `<object>` and `<embed>` entirely |
| `frameAncestors` | `'none'` | Prevents the page being embedded in any frame |
| `baseUri` | `'self'` | Restricts `<base href>` to same origin |
| `upgradeInsecureRequests` | `null` (omitted) | Keeps the directive out of the CSP |
| `crossOriginEmbedderPolicy` | `false` (disabled) | Allows cross-origin reads from API clients |
| `crossOriginResourcePolicy` | `cross-origin` | Permits cross-origin resource consumption |

Helmet also sets these response headers unconditionally:

- `Strict-Transport-Security` (`max-age=…; includeSubDomains`)
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: SAMEORIGIN`
- `Referrer-Policy`
- `X-DNS-Prefetch-Control: off`
- `X-Download-Options: noopen`
- `X-Permitted-Cross-Domain-Policies: none`

### What is already tested

| Test | Headers asserted |
|---|---|
| "sets the key security headers on JSON responses" | `content-security-policy` (defined), `x-content-type-options`, `x-frame-options`, `referrer-policy`, `strict-transport-security` |
| "emits a CSP that lets the Swagger UI assets and inline bootstrap load" | `script-src` contains unpkg + unsafe-inline, `connect-src 'self'`, `img-src 'self' data: https://unpkg.com` |
| "applies the same headers to every response" | `x-content-type-options` on two routes |

---

## Cases to add

### 1. `objectSrc 'none'` is present in the CSP

```ts
it("sets object-src 'none' to block plugin embeds", async () => {
  const csp = (await request(makeApp()).get("/json")).headers["content-security-policy"];
  expect(csp).toContain("object-src 'none'");
});
```

### 2. `frameAncestors 'none'` is present in the CSP

```ts
it("sets frame-ancestors 'none' to prevent clickjacking via embedding", async () => {
  const csp = (await request(makeApp()).get("/json")).headers["content-security-policy"];
  expect(csp).toContain("frame-ancestors 'none'");
});
```

### 3. `baseUri 'self'` is present in the CSP

```ts
it("restricts base-uri to 'self'", async () => {
  const csp = (await request(makeApp()).get("/json")).headers["content-security-policy"];
  expect(csp).toContain("base-uri 'self'");
});
```

### 4. `upgrade-insecure-requests` is NOT present in the CSP

```ts
it("omits upgrade-insecure-requests from the CSP (null directive)", async () => {
  const csp = (await request(makeApp()).get("/json")).headers["content-security-policy"];
  expect(csp).not.toContain("upgrade-insecure-requests");
});
```

### 5. `Cross-Origin-Embedder-Policy` is not set (disabled)

```ts
it("does not set Cross-Origin-Embedder-Policy so cross-origin API clients can read responses", async () => {
  const res = await request(makeApp()).get("/json");
  expect(res.headers["cross-origin-embedder-policy"]).toBeUndefined();
});
```

### 6. `Cross-Origin-Resource-Policy: cross-origin` is set

```ts
it("sets Cross-Origin-Resource-Policy to cross-origin", async () => {
  const res = await request(makeApp()).get("/json");
  expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
});
```

### 7. `X-DNS-Prefetch-Control: off` is set

```ts
it("disables DNS prefetch", async () => {
  const res = await request(makeApp()).get("/json");
  expect(res.headers["x-dns-prefetch-control"]).toBe("off");
});
```

### 8. `X-Permitted-Cross-Domain-Policies: none` is set

```ts
it("blocks cross-domain policy files", async () => {
  const res = await request(makeApp()).get("/json");
  expect(res.headers["x-permitted-cross-domain-policies"]).toBe("none");
});
```

### 9. `HSTS` includes `includeSubDomains`

```ts
it("includes includeSubDomains in Strict-Transport-Security", async () => {
  const hsts = (await request(makeApp()).get("/json")).headers["strict-transport-security"];
  expect(hsts).toContain("includeSubDomains");
});
```

### 10. CSP `default-src 'self'` is present

```ts
it("sets default-src to 'self' as the catch-all fallback", async () => {
  const csp = (await request(makeApp()).get("/json")).headers["content-security-policy"];
  expect(csp).toContain("default-src 'self'");
});
```

### 11. All Helmet headers present on a POST route

```ts
it("applies headers to non-GET methods", async () => {
  const app = express();
  app.use(securityHeaders());
  app.post("/data", (_req, res) => res.json({ ok: true }));

  const res = await request(app).post("/data").send({});
  expect(res.headers["x-content-type-options"]).toBe("nosniff");
  expect(res.headers["content-security-policy"]).toBeDefined();
});
```

---

## Implementation notes

- **No new dependencies.** `express`, `supertest`, and `vitest` are already imported.
- **`makeApp()` reuse.** All new tests can call the existing `makeApp()` helper. Only the POST-route test needs a custom `express()` instance.
- **CSP string format.** Helmet serialises directives as lowercase kebab-case separated by semicolons and spaces, e.g. `object-src 'none'; frame-ancestors 'none'`. Match against `toContain` substrings rather than exact equality to stay resilient to directive ordering changes.
- **Header name casing.** Supertest lowercases all response header names. Use lowercase keys when reading from `res.headers`.

---

## Files touched

| File | Change |
|---|---|
| `server/src/middleware/security.test.ts` | Add the cases listed above |

No production code changes are required.

---

## Acceptance criteria

- [ ] All existing tests continue to pass.
- [ ] Every explicitly configured CSP directive in `security.ts` has at least one assertion.
- [ ] `crossOriginEmbedderPolicy: false` is confirmed absent from response headers.
- [ ] `crossOriginResourcePolicy: cross-origin` is confirmed present.
- [ ] HSTS `includeSubDomains` is asserted.
- [ ] Tests cover at least one non-GET method.
- [ ] `vitest run` exits `0` with no skipped tests.

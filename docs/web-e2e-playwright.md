# End-to-end tests with Playwright

Tracks issue #244.

## Why

`web/src/**/*.test.tsx` are Vitest + jsdom component tests with `../api/apis.js` mocked. Nothing checks that the built web app, the real server and the paywall work together.

## Scope

Five flows, each a separate spec, against a real server and the Vite dev server:

| Spec                      | Flow                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `browse.spec.ts`          | Catalog loads and shows seeded APIs                                                                |
| `search.spec.ts`          | Search / tag filter narrows the list; clearing it restores the list                                |
| `detail.spec.ts`          | Click an API: detail page shows price, method, endpoint; deep link `/apis/:id` works on reload     |
| `provider-signup.spec.ts` | `/provider`: register as publisher, key shown, reload keeps the session key                        |
| `register-api.spec.ts`    | Signed-in provider creates an API; it appears in "My APIs" and, after verification, in the catalog |

Paying through Freighter is **out of scope**. A browser extension wallet can't be driven reliably in CI. Cover the 402 response and the "connect wallet" prompt, not the signature.

## Test environment

```
Playwright ──> Vite dev server :5173 ──(/resources proxy)──> server :4021 ──> Postgres
                                                               │
                                                               ├──> mock upstream :4100   (the "paid API")
                                                               └──> stub facilitator :4200 (x402 verify/settle)
```

### Things the server needs that don't exist yet

1. **Paywall test mode.** There is no flag for this today. The least invasive option is to point `FACILITATOR_URL` at a small stub (`e2e/stubs/facilitator.ts`) that answers `/verify` and `/settle` with success. This needs no server code change. Only add a dedicated `X402_TEST_MODE` flag if the stub turns out to be insufficient, and make it refuse to start when `NODE_ENV=production`.
2. **Registry contract.** `REGISTRY_CONTRACT_ID` and `REGISTRY_SECRET_KEY` are required, and publishing writes on-chain. Options, in order of preference:
   - an injectable no-op registry when `NODE_ENV=test` (check `server/src/config.ts` for an existing seam first)
   - a dedicated testnet contract plus a funded key in CI secrets (slower and flaky; avoid)
3. **Private upstream.** Set `PROXY_ALLOW_PRIVATE_UPSTREAMS=true` so the server will proxy to `localhost:4100`.
4. **Ownership verification.** Have the mock upstream serve whatever token the verification step asks for (see `OwnershipInstructions` in the provider dashboard).

### Layout

```
web/
  playwright.config.ts
  e2e/
    global-setup.ts        # migrate + seed DB, start stubs
    stubs/
      upstream.ts          # tiny node:http server
      facilitator.ts
    fixtures.ts            # seeded API ids, provider helper
    *.spec.ts
```

`playwright.config.ts` should use `webServer` with two entries, so Playwright starts and waits for both processes:

```ts
webServer: [
  { command: "pnpm --filter @zentrixpay/server dev", url: "http://localhost:4021/health", reuseExistingServer: !process.env.CI, env: { ... } },
  { command: "pnpm --filter @zentrixpay/web dev", url: "http://localhost:5173", reuseExistingServer: !process.env.CI },
],
use: { baseURL: "http://localhost:5173", trace: "on-first-retry" },
projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
retries: process.env.CI ? 2 : 0,
```

Confirm the server's health route path before you rely on `/health`.

Use role and label selectors (`getByRole("button", { name: ... })`), which also covers accessibility. Use `data-testid` only where there is no accessible name.

### Scripts

`web/package.json`:

```json
"e2e": "playwright test",
"e2e:ui": "playwright test --ui"
```

Add `@playwright/test` as a dev dependency. Add `web/test-results/` and `web/playwright-report/` to `.gitignore`. Make sure `vitest.config.ts` excludes `e2e/**` so `pnpm test` doesn't pick up the specs.

## CI

Add a separate job to `.github/workflows/pr.yml` so a flaky E2E doesn't hide unit-test results:

```yaml
web-e2e:
  name: Web end-to-end
  runs-on: ubuntu-latest
  needs: node-ci
  services:
    postgres:
      {
        image: postgres:16-alpine,
        env: { POSTGRES_PASSWORD: postgres },
        ports: ["5432:5432"],
        options: '--health-cmd "pg_isready -U postgres" --health-interval 5s --health-retries 10',
      }
  steps:
    - uses: actions/checkout@v7
    - uses: pnpm/action-setup@v6
    - uses: actions/setup-node@v7
      with: { node-version: "20", cache: "pnpm" }
    - run: pnpm install --frozen-lockfile
    - run: pnpm run build:registry-client
    - run: pnpm --filter @zentrixpay/web exec playwright install --with-deps chromium
    - run: pnpm --filter @zentrixpay/web e2e
      env:
        DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
        NODE_ENV: test
        FACILITATOR_URL: http://localhost:4200
        PROXY_ALLOW_PRIVATE_UPSTREAMS: "true"
    - if: failure()
      uses: actions/upload-artifact@v4
      with: { name: playwright-report, path: web/playwright-report }
```

## E2E smoke test checklist for the Try it flow

Unit tests in `web/src/**/*.test.tsx` mock `../api/apis.js` and never exercise the real paywall, the wallet provider or the 402 round-trip. The checklist below expands coverage for `TryItModal` (see `web/src/components/TryItModal.tsx`) beyond those tests. Each item is a candidate spec (e.g. `try-it.spec.ts`) or a scenario inside it.

### Wallet connect mocks

- Stub the Freighter / wallet provider (`window.freighterApi` or the injected wallet context) in `e2e/fixtures.ts` so the "Connect wallet" prompt can be driven without a browser extension.
- Assert the disconnected state: `TryItModal` shows the "Connect wallet" button and the request cannot be sent until a wallet is connected.
- Assert the connected state: after the stub resolves an address, the modal shows the connected address and enables the send/retry action.
- Assert the rejected-connection path: the stub rejects, and the modal surfaces an error without leaving a spinner.

### 402 payment / retry UX

- Point `FACILITATOR_URL` at `e2e/stubs/facilitator.ts`, which answers `/verify` and `/settle` with success.
- Send a request to the paid mock upstream (`:4100`); assert the first response is `402` and the modal renders the payment prompt with the price.
- Approve payment through the wallet stub; assert the request is retried automatically, the retry returns `200`, and the response body is shown.
- Assert the explorer transaction link appears after settlement and points at the stubbed transaction hash.

### Retry after payment failure

- Make the facilitator stub fail `/settle` once; assert the modal shows the payment failure, keeps the request payload, and offers a retry.
- Assert a subsequent retry (with the stub succeeding) completes the request and shows the response.

### Error states

- **Network failure:** abort the upstream request (or stop the mock upstream); assert the modal shows a network error and a retry action.
- **Invalid input / headers:** submit a malformed body or invalid header; assert the server's `400` is surfaced in the modal.
- **Insufficient balance:** have the wallet stub report a balance below the price; assert the modal blocks the payment and explains why.
- **Missing wallet:** with no wallet stub installed, assert the "Connect wallet" prompt is shown and no request is attempted.

### Tracked gaps

The following are **not yet covered** by E2E specs and are tracked as follow-ups to this issue:

- [ ] Wallet connect mocks (stubbed Freighter / wallet provider, connected and rejected states)
- [ ] 402 retry UX (payment prompt, automatic retry, explorer transaction link)
- [ ] Error states (network failure, invalid input/headers, insufficient balance, missing wallet)

## Acceptance

- `pnpm --filter @zentrixpay/web e2e` passes locally with one command, given a local Postgres (see [local-setup.md](local-setup.md)).
- The `web-e2e` job runs on every PR and uploads the trace/report on failure.
- No real network calls: no testnet, no public facilitator, no external upstream.

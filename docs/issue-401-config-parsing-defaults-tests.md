# Issue #401 — Add tests for config parsing and defaults

**GitHub:** [#401](https://github.com/anitajordan22244-afk/zentrixpay/issues/401)  
**Area:** `server/src/config.ts`  
**Test file:** `server/src/config.test.ts` (new)  
**Difficulty:** Medium  
**Labels:** `area: server`, `type: test`, `difficulty: medium`  
**Assignee:** @jattautimothy-droid  
**Due:** December 23, 2026

---

## Summary

`server/src/config.ts` is the trust boundary for every environment variable the server consumes: a zod schema with defaults and refinements, network-preset injection, a mainnet safety guard, and an upstream-secret key ring. None of it is tested — there is no `server/src/config.test.ts`. The MCP package already tests its equivalent (`mcp/src/config.test.ts`), so the server is the uncovered half. This task adds `server/src/config.test.ts` and the minimal exports needed to make `config.ts` testable without triggering its import-time `process.exit`.

---

## Background

### What `config.ts` does today

1. `dotenv.config()` at import time, then `applyNetworkEnvDefaults(process.env)` (from `@zentrixpay/registry-client`) fills unset Stellar vars from the `STELLAR_NETWORK` preset (`NETWORK`, `SOROBAN_RPC_URL`, `USDC_CONTRACT_ID`, `REGISTRY_CONTRACT_ID` — testnet ships defaults, mainnet does not).
2. `envSchema.safeParse(...)` validates the merged environment. On failure it logs `config_invalid` and `process.exit(1)`.
3. `validateNetworkConfig(...)` produces **warnings only** (logged, never fatal) for internally inconsistent network settings.
4. `mainnetSafetyViolations(cfg)` — already exported "so tests can exercise the logic without calling process.exit" — returns violations such as `PROXY_ALLOW_PRIVATE_UPSTREAMS=true` under mainnet; the module exits when any exist.
5. `buildEffectiveKeyRing()` parses `UPSTREAM_SECRET_KEYS` (takes precedence) or wraps `UPSTREAM_SECRET_KEY` as a one-entry ring, exiting on a malformed ring. The result is exported as `upstreamKeyRing`.

### Why it is not trivially testable

The module parses at import time and side-effects (`dotenv`, `process.exit`) run on import. The tests therefore need either heavy module mocking or a small, behavior-preserving refactor that lifts the parsing into a pure function. The repo already has both precedents:

- `mcp/src/config.ts` exposes pure `buildConfig(env)` / `resolveConfig(env)` with a thin imperative wrapper; `mcp/src/config.test.ts` tests only the pure surface.
- `server/src/schemas/requests.test.ts` imports schemas lazily inside tests.
- `server/src/cors.test.ts` uses `vi.mock("./config.js", …)` and `vi.resetModules()` when a module's config dependency must be controlled.

### Recommended refactor (minimal, behavior-preserving)

In `server/src/config.ts`:

- Export the schema: `export const envSchema` (it is currently a module-local `const`).
- Add and export a pure builder that everything else calls:

```ts
export type ServerConfigParseResult =
  | { ok: true; data: ServerEnv }
  | { ok: false; issues: ReturnType<typeof envSchema.safeParse> };

export function buildServerConfig(env: NodeJS.ProcessEnv): ServerConfigParseResult {
  const parsed = envSchema.safeParse(applyNetworkEnvDefaults({ ...env }));
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, issues: parsed.error.format() };
}
```

(`ServerEnv` is `z.infer<typeof envSchema>`, exported alongside the schema.) The requirement on the builder is that it never reads `process.env`, never logs, and never exits. The module top level then becomes:

```ts
const result = buildServerConfig(process.env);
if (!result.ok) { rootLogger.error({ event: "config_invalid", … }); process.exit(1); }
export const config = result.data;
```

- Export `buildEffectiveKeyRing` (or an equivalent pure `keyRingFromConfig(config)`) so the ring logic is testable; keep the exit-on-bad-ring behavior in the top-level wiring.
- Leave `mainnetSafetyViolations` as-is; it is already exported for exactly this purpose.

If the contributor prefers zero-refactor, an alternative is `vi.mock("dotenv", …)` + `vi.stubEnv` + `vi.resetModules()` + dynamic `import("./config.js")` per case, with `vi.spyOn(process, "exit").mockImplementation(() => { throw new Error("exit") })`. That works but makes every defaults assertion indirect; the pure-function route is preferred and matches the MCP package.

---

## Cases to add

### 1. Defaults for an empty (preset-filled) environment

With only `STELLAR_NETWORK: "testnet"` supplied (plus the vars the preset injects), assert the documented defaults, at minimum:

| Field | Expected |
|---|---|
| `NODE_ENV` | `"development"` |
| `PORT` | `4021` |
| `BASE_URL` / `WEB_APP_URL` | `http://localhost:4021` / `http://localhost:5173` |
| `FACILITATOR_URL` | `https://www.x402.org/facilitator` |
| `IDEMPOTENCY_TTL_MS` | `86_400_000` |
| `PROXY_MAX_REQUEST_BODY` | `"5mb"` |
| `PROXY_MAX_RESPONSE_BYTES` | `10 * 1024 * 1024` |
| `PROXY_DEFAULT_TIMEOUT_MS` / `PROXY_MAX_TIMEOUT_MS` | `15_000` / `25_000` |
| `PROXY_IDEMPOTENCY_TTL_MS` / `_MAX_ENTRIES` / `_MAX_BODY_BYTES` | `3_600_000` / `1000` / `256 * 1024` |
| `PROXY_BUFFER_CONCURRENCY` | `64` |
| `PROXY_402_RATE_LIMIT_MAX` / `_WINDOW_MS` | `60` / `60_000` |
| `PROXY_API_CACHE_TTL_MS` | `5_000` |
| `HEALTH_CHECK_INTERVAL_MS` / `_TIMEOUT_MS` / `_FAILURE_THRESHOLD` / `_MAX_BACKOFF_MS` | `60_000` / `5_000` / `3` / `3_600_000` |
| `RUN_BACKGROUND_WORKERS` / `REQUIRE_REQUEST_SIGNATURE` / `READINESS_REQUIRE_FACILITATOR` | `true` / `false` / `true` |
| `SIGNATURE_MAX_SKEW_MS` / `REQUEST_TIMEOUT_MS` / `GRACEFUL_SHUTDOWN_TIMEOUT_MS` | `300_000` / `30_000` / `10_000` |
| `MAX_JSON_BODY_SIZE` | `"1mb"` |
| `RATE_LIMIT_PUBLISH_IP_MAX` / `_WINDOW_MS` / `RATE_LIMIT_PUBLISH_WALLET_MAX` / `_WINDOW_MS` | `20` / `60_000` / `10` / `3_600_000` |
| `RATE_LIMIT_REGISTER_IP_MAX` / `_WINDOW_MS` | `5` / `3_600_000` |
| `API_CALL_RETENTION_DAYS` / `_INTERVAL_MS` / `_BATCH_SIZE` | `180` / `3_600_000` / `1_000` |
| `DB_POOL_MAX` / `DB_STATEMENT_TIMEOUT_MS` / `DB_SLOW_QUERY_MS` | `10` / `30_000` / `500` |

Use `toMatchObject` against a literal object so a new defaulted field fails loudly only when the assertion is extended intentionally.

### 2. Network preset injection

- `STELLAR_NETWORK` unset → resolves to testnet; preset fills `SOROBAN_RPC_URL`, `USDC_CONTRACT_ID`, `REGISTRY_CONTRACT_ID`, `NETWORK` with the testnet values from `packages/registry-client/src/networks.ts`.
- An explicitly set `SOROBAN_RPC_URL` (or `NETWORK`, etc.) **overrides** the preset value.
- `STELLAR_NETWORK: "mainnet"` selects the mainnet preset; because mainnet has `defaultRegistryContractId: null`, a missing `REGISTRY_CONTRACT_ID` / `USDC_CONTRACT_ID` becomes a schema failure, not a silent default.

### 3. Coercion and enum strictness

- `PORT: "4021"` (string) parses to the number `4021`.
- `PORT: "abc"` fails; `NODE_ENV: "staging"` fails (enum), never silently defaults.
- `DB_POOL_MAX: "0"` and `"201"` fail the `.min(1)/.max(200)` bounds; `"10"` parses.

### 4. `envBoolean` semantics (why not `z.coerce.boolean()`)

- `REQUIRE_REQUEST_SIGNATURE: "false"` parses to `false` — the trap `Boolean("false") === true` that `server/src/lib/envBoolean.ts` exists to avoid.
- `RUN_BACKGROUND_WORKERS: "TRUE"` (or any non-`"true"/"false"` spelling) is a schema failure, not a truthy default. Cover one of `READINESS_REQUIRE_FACILITATOR` / `PROXY_ALLOW_PRIVATE_UPSTREAMS` with the same two assertions.

### 5. Refinements and formats

- `API_CALL_RETENTION_DAYS`: `0` ok (keep forever), `90` ok, `89` fails with the refine message.
- `UPSTREAM_SECRET_KEY`: 64 hex chars ok (mixed case ok), 63 chars fails, non-hex fails.
- `SOROBAN_RPC_URL: "not a url"` and `SENTRY_DSN: "not a url"` fail; valid URLs pass.

### 6. Required-variable failures name the field

For each of `DATABASE_URL`, `NETWORK`, `USDC_CONTRACT_ID`, `REGISTRY_CONTRACT_ID`, `REGISTRY_SECRET_KEY` (with the rest valid): the parse fails and the flattened issues mention that variable's own message (e.g. `"DATABASE_URL (Postgres connection string) is required"`), so an operator sees which var to fix.

### 7. `mainnetSafetyViolations`

- Testnet config → `[]` regardless of unsafe settings.
- Mainnet + `PROXY_ALLOW_PRIVATE_UPSTREAMS: "true"` → exactly one violation, mentioning SSRF.
- Mainnet without it → `[]` (the guard is exhaustive today; extend the test when a new rule lands).

### 8. Key-ring construction

- Neither secret var set → `upstreamKeyRing` (via the exported pure builder) is `[]`.
- Only `UPSTREAM_SECRET_KEY` set → single entry `{ id: "default", hex }`.
- Both set → `UPSTREAM_SECRET_KEYS` wins; the ring reflects its ordered `id:hex64` pairs with the first entry active.
- A malformed ring string throws from `parseKeyRing` and is surfaced by the builder rather than silently ignored.

### 9. Parse is pure and deterministic

- Rebuilding from the same env object yields deep-equal results and never mutates the input env (`{ ...env }` spread before preset application).
- The builder never touches `process.env`, never logs, and never exits — assert by construction (function signature takes `env`), plus a determinism test mirroring `mcp/src/config.test.ts`'s "purity" block.

---

## Implementation notes

- **Test-file placement.** `server/src/config.test.ts` — the vitest include pattern is `src/**/*.test.ts` (`server/vitest.config.ts`), so the file is picked up by `pnpm --filter @zentrixpay/server test`.
- **Keep hermetic.** Mock `dotenv` (`vi.mock("dotenv", () => ({ config: vi.fn() }))`) or pass an explicit env object to the pure builder so a developer's real `server/.env` can never leak into results. Tests must not depend on `NODE_ENV=test` being set by the runner for anything other than store selection.
- **Types.** Exported types (`ServerConfigParseResult`, or whatever shape is chosen) must keep `pnpm --filter @zentrixpay/server typecheck` green; avoid `any` and avoid widening `config`'s inferred type.
- **No behavior drift.** The refactor must keep the startup contract identical: same log event names (`config_invalid`, `network_config_issue`, `config_invalid_key_ring`, `mainnet_unsafe_config`), same exit codes, same warning-only treatment of `validateNetworkConfig` issues. If convenient, one test may assert `validateNetworkConfig` warnings are non-fatal by checking the pure path returns ok alongside them.
- **No new dependencies.** zod, vitest, and `@zentrixpay/registry-client` are already available to the server package.

---

## Files touched

| File | Change |
|---|---|
| `server/src/config.ts` | Export `envSchema`; add exported pure `buildServerConfig(env)`; export the key-ring builder; route the top-level imperative code through them (no behavior change) |
| `server/src/config.test.ts` | New file covering the cases above |

---

## Acceptance criteria

- [ ] All existing server tests still pass.
- [ ] Every defaulted field listed in case 1 is asserted numerically/lexically, not by snapshot alone.
- [ ] Preset injection and explicit-override precedence are both covered for at least `SOROBAN_RPC_URL` and `NETWORK`.
- [ ] `envBoolean`'s `"false"` trap and strict-spelling rejection are covered for at least two flags.
- [ ] `API_CALL_RETENTION_DAYS` refine boundaries (0 / 89 / 90) and `UPSTREAM_SECRET_KEY` hex validation are covered.
- [ ] `mainnetSafetyViolations` has tests for the testnet, unsafe-mainnet, and safe-mainnet paths.
- [ ] Key-ring precedence (`UPSTREAM_SECRET_KEYS` over `UPSTREAM_SECRET_KEY`) and malformed-ring failure are covered.
- [ ] Invalid-environment assertions name the offending variable, mirroring the operator-facing messages.
- [ ] `pnpm --filter @zentrixpay/server typecheck` and `pnpm --filter @zentrixpay/server test` exit `0` with no skipped tests.

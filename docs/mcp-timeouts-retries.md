# MCP Timeouts and Retries

Every outbound HTTP call the ZentrixPay MCP server makes runs under a deadline,
and idempotent calls retry transient failures with bounded, jittered backoff.

- [Timeouts](#timeouts) — `mcp/src/httpTimeout.ts`
- [Retries](#retries) — `mcp/src/retry.ts`
- [Rate limits and client retry guidance](#rate-limits-and-client-retry-guidance)

## Timeouts

Every outbound HTTP call the ZentrixPay MCP server makes runs under a deadline.
Without one, a hung or black-holed connection blocks the tool call forever — and
for a stdio MCP server that means the agent waits indefinitely with nothing to
react to.

Implementation: [`mcp/src/httpTimeout.ts`](../mcp/src/httpTimeout.ts).

### How it works

Each request is issued with an `AbortController`. A timer started alongside the
request aborts it when the budget elapses, which releases the socket rather than
leaving it dangling, and the caller receives a `RequestTimeoutError`.

That error is deliberately distinguishable from a caller-initiated cancellation:
only a budget overrun produces `RequestTimeoutError`. It maps to the `timeout`
category in the [error reference](mcp-error-reference.md), so an agent sees:

```text
ZentrixPay API request failed: Request timed out after 15000ms (http). Raise ZENTRIXPAY_HTTP_TIMEOUT_MS if this endpoint is legitimately slow.
Source: ZentrixPay API · Category: timeout
Next: The request exceeded its configured timeout. Retry, or raise ZENTRIXPAY_HTTP_TIMEOUT_MS for a slow endpoint.
```

If the caller passes its own `AbortSignal`, it is honoured too — aborting either
the caller's signal or the deadline aborts the request.

### Budgets

Budgets differ by service because the work differs: a catalog read should be
quick, while an x402 payment includes on-chain settlement and is legitimately
slow.

| Service   | Env var                         | Default | Covers                                                    |
| --------- | ------------------------------- | ------- | --------------------------------------------------------- |
| `http`    | `ZENTRIXPAY_HTTP_TIMEOUT_MS`    | 15000   | ZentrixPay API and the sponsored-account service          |
| `horizon` | `ZENTRIXPAY_HORIZON_TIMEOUT_MS` | 15000   | Horizon account and balance reads                         |
| `soroban` | `ZENTRIXPAY_SOROBAN_TIMEOUT_MS` | 20000   | Soroban RPC (`zentrixpay_tx_status`, registry transport)  |
| `payment` | `ZENTRIXPAY_PAYMENT_TIMEOUT_MS` | 45000   | x402 paid fetches for `zentrixpay_buy` and publish verify |

Rules:

- Values are milliseconds.
- **`0` disables** the deadline for that service.
- A malformed or negative value falls back to the default rather than failing
  startup — a typo must not brick the server.
- Fractional values are floored.

### Checking the active budgets

`zentrixpay_network_profile` reports them, so an operator diagnosing a slow or
hanging tool does not have to inspect the environment:

```json
{
  "stellarNetwork": "testnet",
  "timeouts": "http=15000ms, horizon=15000ms, soroban=20000ms, payment=45000ms"
}
```

### Tuning

- **Self-hosted or cold-start backend** (a free-tier host can take >15s to wake):
  raise `ZENTRIXPAY_HTTP_TIMEOUT_MS`.
- **Slow or rate-limited RPC provider**: raise `ZENTRIXPAY_SOROBAN_TIMEOUT_MS`.
- **Congested network at settlement time**: raise `ZENTRIXPAY_PAYMENT_TIMEOUT_MS`.
  Do not lower it below the default — aborting mid-settlement gives the agent an
  ambiguous result for a payment that may still land on-chain.

### Per-tool overrides

Budgets are per **service**, which is the right granularity for most
deployments and the wrong one for a few specific tools. `zentrixpay_publish` and
`zentrixpay_register_onchain` do markedly more work than a catalog read, yet all
three sit under the same `http` budget. Raising `ZENTRIXPAY_HTTP_TIMEOUT_MS` to
accommodate the slow ones also makes every quick call wait four times as long
before giving up — the opposite of what a deadline is for.

`ZENTRIXPAY_TOOL_TIMEOUTS` overrides the budget for named tools only:

```
ZENTRIXPAY_TOOL_TIMEOUTS="zentrixpay_publish=120000,zentrixpay_browse=5000"
```

Every tool not named there keeps its service budget.

| Aspect            | Behaviour                                                                    |
| ----------------- | ---------------------------------------------------------------------------- |
| Format            | `tool=milliseconds`, separated by commas or whitespace                       |
| Tool name         | The `zentrixpay_` prefix is optional — `publish=120000` works                |
| `0`               | Disables the deadline for that tool, exactly as it does for a service budget |
| Precedence        | A per-tool override always wins over the service budget                      |
| Duplicate entries | The last one wins, so a list can be built by appending                       |
| Malformed entry   | Reported and skipped; the remaining entries still apply                      |

In a client config:

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "ZENTRIXPAY_TOOL_TIMEOUTS": "zentrixpay_publish=120000,zentrixpay_buy=90000"
      }
    }
  }
}
```

A malformed entry never stops the server from starting. An MCP server that
refuses to launch over a typo in an optional tuning variable is worse than one
that runs with a default, so `publish=oops,browse=5000` applies the `browse`
override and reports the bad entry.

Note the failure this cannot catch on its own: `zentrixpay_publsh=120000` parses
perfectly and applies to nothing. Validate override names against the real tool
list (`unknownToolNames`) rather than assuming a parsed entry took effect.

#### Which tools are worth overriding

- **`zentrixpay_publish` / `zentrixpay_register_onchain`** — metadata upload plus
  an on-chain registration. Raise these rather than the `http` budget.
- **`zentrixpay_buy`** — already on the generous `payment` budget; override only
  if your settlement path is unusually slow.
- **`zentrixpay_browse` / `zentrixpay_search`** — catalog reads. Lowering these
  makes an unresponsive backend surface quickly instead of stalling the agent.

### Coverage

- [`mcp/src/httpTimeout.test.ts`](../mcp/src/httpTimeout.test.ts) — budget
  resolution and the abort path, driven with fake timers
- [`mcp/src/toolTimeouts.test.ts`](../mcp/src/toolTimeouts.test.ts) — real tools
  failing fast against a deliberately slow (never-answering) fetch
- [`mcp/src/toolTimeoutOverrides.test.ts`](../mcp/src/toolTimeoutOverrides.test.ts)
  — per-tool override parsing, precedence, and malformed-entry handling

## Retries

A single dropped connection or a 503 from a cold-starting backend used to fail a
whole tool call, leaving the agent to decide whether retrying was safe. For reads
it usually is, so idempotent calls now retry automatically.

Implementation: [`mcp/src/retry.ts`](../mcp/src/retry.ts).

### What retries, and what never does

| Call                                                     | Retried | Why                                                   |
| -------------------------------------------------------- | ------- | ----------------------------------------------------- |
| `GET` / `HEAD` on the ZentrixPay API                     | yes     | Safe to replay                                        |
| Horizon account and balance reads                        | yes     | Safe to replay                                        |
| Soroban `getTransaction`                                 | yes     | A read, despite being an HTTP POST                    |
| `POST` / `PUT` / `PATCH` / `DELETE` on the API           | **no**  | May create a resource or trigger server-side work     |
| **x402 paid fetches** (`zentrixpay_buy`, publish verify) | **no**  | A replay could sign and settle a second USDC transfer |

Payments are excluded by construction rather than by a status check: retrying is
opt-in per call site, and the payment path never opts in.

### Policy

| Setting    | Env var                          | Default | Meaning                                     |
| ---------- | -------------------------------- | ------- | ------------------------------------------- |
| attempts   | `ZENTRIXPAY_RETRY_ATTEMPTS`      | 3       | Total attempts including the first          |
| base delay | `ZENTRIXPAY_RETRY_BASE_DELAY_MS` | 250     | Delay before the first retry, then doubling |
| max delay  | `ZENTRIXPAY_RETRY_MAX_DELAY_MS`  | 4000    | Ceiling applied before jitter               |

- **Bounded** — a fixed attempt cap and delay ceiling, so a failing dependency
  degrades into a slightly slower error, never an unbounded stall.
- **Jittered** — delays use _full jitter_, a uniform draw from `[0, capped]`, so
  concurrent agents do not retry in lockstep against a struggling service.
- `ZENTRIXPAY_RETRY_ATTEMPTS=1` disables retrying entirely.
- A malformed value falls back to the default rather than failing startup.

Retried conditions: transport failures (`fetch failed`, `ECONNREFUSED`,
`ENOTFOUND`, …), request timeouts, and HTTP 408, 425, 429, 500, 502, 503, 504.
A caller-initiated abort is never retried — the caller asked to stop. Client
errors (400, 401, 402, 403, 404, 409, 422) are not retried because retrying
cannot fix them.

When a server sends `Retry-After`, it is honoured in place of computed backoff,
clamped to the max delay so a mistaken or hostile header cannot stall a call.

### Polling that outlives a failed request

`zentrixpay_publish_status` with `wait: true` reads `/resources/:id/meta` and
`/resources/:id/verification` on every poll, each with the retry policy above.
When one of them still fails after its last attempt, the poll fails and the tool
returns an error — unless the other endpoint already reported a terminal
`verificationStatus` (`verified`, `rejected`, or `skipped`). Both endpoints
read the same status, and a settled status never returns to `pending`, so that
poll has settled: polling stops there and the snapshot reports the terminal
status. Fields only the failed endpoint carries come back `null` — the
`verification` details when `/verification` failed, `onchainStatus` and
`onchainTxHash` when `/meta` did.

### Observability

Each retry writes one greppable line to stderr:

```text
ZentrixPay MCP: retrying GET /resources — attempt 2/3 failed (HTTP 503); next attempt in 312ms
```

`zentrixpay_network_profile` reports the active policy:

```json
{ "retries": "attempts=3, baseDelay=250ms, maxDelay=4000ms, jitter=full" }
```

### Coverage

- [`mcp/src/retry.test.ts`](../mcp/src/retry.test.ts) — bounds, backoff, jitter,
  `Retry-After`, and the retry-log format, with sleep and randomness injected
- [`mcp/src/toolRetries.test.ts`](../mcp/src/toolRetries.test.ts) — real tools
  recovering from transient failures, and payments issued exactly once
- [`mcp/src/publishStatusRetry.test.ts`](../mcp/src/publishStatusRetry.test.ts) —
  `zentrixpay_publish_status` stopping at a terminal status while a companion
  request exhausts its retries

## Rate limits and client retry guidance

The retry policy above belongs to the MCP server. An MCP client or agent should
not stack a second tight retry loop on top of it. When a tool call still fails
after the server's retries, branch on the stable error code in
`structuredContent.code` (see [`mcp-error-codes.md`](mcp-error-codes.md)) and its
`retry` safety verdict rather than on the error prose.

### What the server already handles

| Situation                                                        | Server behaviour                                                                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET` / `HEAD` / `OPTIONS` reads, Horizon reads, Soroban reads   | Retried up to `ZENTRIXPAY_RETRY_ATTEMPTS` (default 3) with full-jitter backoff                                       |
| HTTP 408, 425, 429, 500, 502, 503, 504                           | Retried for idempotent calls only; `Retry-After` is honoured up to `ZENTRIXPAY_RETRY_MAX_DELAY_MS` (default 4000 ms) |
| `POST` / `PUT` / `PATCH` / `DELETE` mutations                    | Not retried automatically                                                                                            |
| x402 paid fetches (`zentrixpay_buy`, `zentrixpay_call`, publish) | Never retried automatically — a replay could settle a second USDC transfer                                           |

Because `Retry-After` is clamped to the retry delay ceiling, a rate-limit window
longer than `ZENTRIXPAY_RETRY_MAX_DELAY_MS` can exhaust the server's retries
before the window clears. The client must still wait the advertised interval
before making its own retry.

### Rate limits

The ZentrixPay API answers a throttled request with HTTP `429`, a JSON body
`{ "error": "Too many requests", "code": "RATE_LIMITED", "retryAfterSeconds": <n> }`,
and these headers:

- `Retry-After: <seconds>` — wait at least this long before retrying.
- `RateLimit-Limit`, `RateLimit-Remaining` — the current window budget.
- `RateLimit-Reset` — when the window resets, as Unix epoch seconds.

The MCP server maps a `429` to `MV_RATE_LIMITED` (`category: "rate_limit"`,
`retry: "safe"`). Retrying immediately extends the throttle. Honour `Retry-After`
when the tool result exposes it — for example in the sponsored-account
diagnostics line or in `zentrixpay_call`'s allowlisted response `headers`
(`retry-after`, `ratelimit-*`, `x-ratelimit-*`). Otherwise back off
conservatively as shown below.

Default server-side limiter windows (all configurable through the server
environment; see [`server-env.md`](server-env.md) and
[`server/src/config.ts`](../server/src/config.ts)):

| Route                             | Default limit                                    | Key / env vars                                                                                                                           |
| --------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /publishers`                | 5 per hour                                       | Per IP; `RATE_LIMIT_REGISTER_IP_MAX`, `RATE_LIMIT_REGISTER_IP_WINDOW_MS`                                                                 |
| `POST /apis` (register an API)    | 20 per minute per IP, 10 per hour per wallet     | `RATE_LIMIT_PUBLISH_IP_MAX` / `RATE_LIMIT_PUBLISH_IP_WINDOW_MS`, `RATE_LIMIT_PUBLISH_WALLET_MAX` / `RATE_LIMIT_PUBLISH_WALLET_WINDOW_MS` |
| `POST /apis/:id/verify-ownership` | 5 per minute per API, 10 per minute per provider | Hard-coded in `server/src/middleware/ownershipVerifyRateLimit.ts`                                                                        |
| `ANY /api/:id/*` (paid proxy)     | 60 per minute                                    | Per IP; `PROXY_402_RATE_LIMIT_MAX` (0 disables), `PROXY_402_RATE_LIMIT_WINDOW_MS`                                                        |

For upstream APIs called through `zentrixpay_call`, an upstream `429` is returned
with `status: 429` and `charged: false`. Read `retry-after` and the rate-limit
headers from the result's `headers` object before repeating the call.

### Choosing a retry wait by failure

| Error code (or category)                                                                                                                                     | Retry?                           | Suggested client action                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MV_RATE_LIMITED` (`rate_limit`, 429)                                                                                                                        | Safe after a wait                | Honour `Retry-After` when available; otherwise start around 1 s, double up to a 30 s cap, and apply full jitter. Stop after 3–5 attempts.                                                   |
| `MV_TIMEOUT` (`timeout`, 408 / 504)                                                                                                                          | Safe                             | Retry 1–2 times after a 500 ms–2 s jittered wait. If the same tool keeps timing out, raise the relevant timeout or per-tool override instead of retrying more.                              |
| `MV_NETWORK_UNREACHABLE` (`network`)                                                                                                                         | Safe                             | Retry up to 2 times with 1 s then 2 s jittered waits. Idempotent reads already retried on the server; check connectivity before adding more attempts.                                       |
| `MV_UPSTREAM_ERROR` (`server`, 5xx)                                                                                                                          | Safe                             | Wait about 1 s and retry up to 2 times. For mutations, confirm state with `zentrixpay_browse` / `zentrixpay_my_apis` before repeating the call.                                             |
| `MV_PAYMENT_REQUIRED`, `MV_PAYMENT_CEILING_EXCEEDED`, `MV_INSUFFICIENT_FUNDS`, `MV_WALLET_MISSING`                                                           | Safe only after fixing the cause | Do not loop. Fund the wallet, raise `maxAutoPayUsdc` / `ZENTRIXPAY_MAX_AUTO_PAY_USDC`, or connect a wallet, then retry once.                                                                |
| `MV_PAYMENT_REJECTED` (`check first`)                                                                                                                        | Conditional                      | Never retry automatically. Check `zentrixpay_purchase_history` and, if a hash is known, `zentrixpay_tx_status`; see [`mcp-x402-retry-classification.md`](mcp-x402-retry-classification.md). |
| `MV_STATE_LOCKED` (`conflict`)                                                                                                                               | Safe                             | Another tool call holds the state lock; wait 100–500 ms and retry once or twice.                                                                                                            |
| `MV_ARGUMENT_INVALID`, `MV_AUTH_REQUIRED`, `MV_AUTH_REJECTED`, `MV_API_KEY_REVOKED`, `MV_CLOCK_SKEW`, `MV_NOT_FOUND`, `MV_CONTRACT_ERROR`, `MV_TOOL_UNKNOWN` | Not useful as-is                 | Fix the arguments, credentials, clock, or resource id first. `MV_CLOCK_SKEW` retries safely after syncing the clock.                                                                        |
| `MV_UNKNOWN`                                                                                                                                                 | Once                             | Retry once after a short jittered wait; if it persists, report the tool name and correlation id.                                                                                            |

### Reference client backoff

Use a bounded, full-jitter backoff and never retry payment stages that could
have signed or submitted a transaction:

```text
const RETRYABLE = new Set([
  "MV_RATE_LIMITED",
  "MV_TIMEOUT",
  "MV_NETWORK_UNREACHABLE",
  "MV_UPSTREAM_ERROR",
  "MV_STATE_LOCKED",
]);

for (let attempt = 0; attempt < 3; attempt++) {
  const result = await callTool(...);
  if (!result.isError) return result;

  const code = result.structuredContent?.code;
  if (!RETRYABLE.has(code)) return result;

  const base = code === "MV_RATE_LIMITED" ? 1_000 : 250;
  const cap = code === "MV_RATE_LIMITED" ? 30_000 : 4_000;
  const jittered = Math.random() * Math.min(cap, base * 2 ** attempt);
  const retryAfterMs = readRetryAfterIfPresent(result); // honour when available
  await sleep(Math.max(jittered, retryAfterMs ?? 0));
}
```

If the tool call is still failing after this small client budget, stop and
surface the error to the operator rather than looping. For a persistently slow
endpoint, tune the server budgets described in [Tuning](#tuning) instead of
retrying more aggressively.

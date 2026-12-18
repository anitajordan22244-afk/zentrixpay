# Prepaid API call credits

This document describes the implementation design: x402-paid bundle purchases,
a per-API/per-wallet balance and append-only ledger, and Stellar wallet-signed
request authentication for spends.

Credits are scoped to one API and one Stellar wallet. A credit represents one
call to that API, regardless of the endpoint's per-call price rule. To keep a
bundle valid for every configured endpoint, its x402 purchase price is the
highest configured per-call price (including the API default) multiplied by
the requested number of calls.

## Purchase, balance, and spend

- `POST /apis/:id/credits/purchase` accepts `{"calls": 1000}` and is protected
  by x402. The payment goes to the API's configured payout wallet. On
  settlement, the caller receives the requested credits in that API's ledger.
- `GET /apis/:id/credits/balance?walletAddress=G...` returns the wallet's
  current balance for that API.

> **Status on `main`:** the purchase and balance routes above are designed but
> not mounted in `server/src/routes/apis.ts` yet (the service functions exist).
> Until they are, read balances with
> [`GET /payers/:address/entitlements`](#check-a-balance) and treat the
> purchase examples as the planned contract. Spending credits works today.

- A call to `/api/:id/*` spends one credit instead of requiring a per-call
  x402 payment when it includes all four headers:
  `X-Credit-Wallet`, `X-Credit-Timestamp`, `X-Credit-Nonce`, and
  `X-Credit-Signature`.

The signature is a base64 Stellar Ed25519 signature over this exact UTF-8
message, with newline separators and no trailing newline:

```text
zentrixpay:api-credit-spend:v2
<wallet-address>
<api-id>
<uppercase-method>
<request path without query>
<canonical query string>
<unix timestamp in seconds>
<unique nonce>
<lowercase hex SHA-256 of the raw request body>
```

The canonical query string is the query's parameters sorted by name then value
and re-encoded with `URLSearchParams` (no leading `?`); it is empty when the
request has no query. Changing any query parameter invalidates the signature.

Wallets may sign either the raw message bytes or, per SEP-53 (as Freighter's
`signMessage` does), the SHA-256 of `"Stellar Signed Message:\n"` followed by
the message bytes. Both are accepted.

For an empty body, hash the empty byte string. The request path is the
origin-form path as sent (for example, `/api/weather/v1/forecast` with the
query `units=metric`). Nonces must be 16–128 characters
from `A-Z`, `a-z`, `0-9`, `.`, `_`, `~`, and `-`; timestamps must be within
the configured signature clock-skew window. A caller can sign the message
with its Stellar account key; the API never asks for or stores that key.

Credit balances and ledger entries are updated in one PostgreSQL transaction.
Spends are accepted only when an atomic conditional balance decrement succeeds.
The ledger enforces a unique `(API, wallet, nonce)` spend, so retries cannot
spend the same signed request twice; concurrent distinct requests cannot reduce
the balance below zero. Purchase references are unique to prevent a settled
payment being credited more than once.

## Using a pass or free quota

An active access pass or the API's daily free-call quota is only applied to a
wallet the caller proves it controls. A wallet address alone is public, so a
payment header that merely names a wallet is ignored for passes and free calls.
Prove the wallet in one of two ways:

- **Signed access request:** send `X-Access-Wallet`, `X-Access-Timestamp`,
  `X-Access-Nonce` and `X-Access-Signature`. The signed message has the same
  fields and rules as a credit spend (above), but its first line is
  `zentrixpay:api-access:v1`. Each nonce can be used once within the
  clock-skew window. An invalid or replayed signature gets `401`.
- **Signed x402 payment:** an `X-PAYMENT` / `PAYMENT-SIGNATURE` header whose
  USDC transfer authorization is signed by the paying wallet.

Without either proof, the call goes to the normal x402 paywall (`402`).

## Examples

The examples use `https://gateway.example.com` as `BASE_URL`, the API id
`weather` and the wallet `GABC...XYZ`. Replace them with your own values.

### Buy a credit bundle (planned route)

The first request has no payment and gets the x402 price for the bundle:

```http
POST /apis/weather/credits/purchase HTTP/1.1
Host: gateway.example.com
Content-Type: application/json

{"calls": 100}
```

```http
HTTP/1.1 402 Payment Required
PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6Mi...
```

The price is the API's highest per-call price multiplied by `calls`. Retry the
same request with the signed payment (`X-PAYMENT` / `PAYMENT-SIGNATURE`), the
way any x402 client does. Once the payment settles, the wallet that paid holds
100 more credits for `weather`.

### Check a balance

`GET /payers/:address/entitlements` lists every API the wallet holds credits or
passes for. It is signed by the wallet itself: `X-Wallet-Timestamp` is the Unix
time in seconds and `X-Wallet-Signature` is a base64 Ed25519 signature over
this message (newline-separated, no trailing newline):

```text
zentrixpay:wallet-auth
GET
/payers/<wallet-address>/entitlements
<wallet-address>
<unix timestamp in seconds>
```

```bash
curl -s "$BASE_URL/payers/GABC...XYZ/entitlements" \
  -H "X-Wallet-Timestamp: $TS" \
  -H "X-Wallet-Signature: $SIG"
```

```json
{
  "payer": "GABC...XYZ",
  "passes": [],
  "credits": [
    {
      "apiId": "weather",
      "apiName": "Weather API",
      "balance": 99,
      "updatedAt": "2026-03-01T12:00:00.000Z"
    }
  ]
}
```

Only balances of at least 1 are listed: an API missing from `credits` means
the wallet has no credits left for it.

### Spend a credit with Node.js

This signs a `GET /api/weather/v1/forecast?units=metric` call with
`@stellar/stellar-sdk` and sends it with the four `X-Credit-*` headers. The
query is part of the signature, so sign the exact URL you send.

```js
import { createHash, randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";

const BASE_URL = "https://gateway.example.com";
const apiId = "weather";
const keypair = Keypair.fromSecret(process.env.STELLAR_SECRET_KEY);

const method = "GET";
const path = `/api/${apiId}/v1/forecast`;
const query = new URLSearchParams({ units: "metric" });
query.sort(); // canonical order: by name, then value
const body = ""; // GET has no body: hash the empty string
const timestamp = Math.floor(Date.now() / 1000).toString();
const nonce = randomUUID(); // 36 chars from the allowed set

const message = [
  "zentrixpay:api-credit-spend:v2",
  keypair.publicKey(),
  apiId,
  method,
  path,
  query.toString(),
  timestamp,
  nonce,
  createHash("sha256").update(body).digest("hex"),
].join("\n"); // no trailing newline

const signature = keypair.sign(Buffer.from(message, "utf8")).toString("base64");

const res = await fetch(`${BASE_URL}${path}?${query}`, {
  method,
  headers: {
    "X-Credit-Wallet": keypair.publicKey(),
    "X-Credit-Timestamp": timestamp,
    "X-Credit-Nonce": nonce,
    "X-Credit-Signature": signature,
  },
});
console.log(res.status, await res.text());
```

For a `POST`, sign `"POST"` and the SHA-256 of the exact bytes you send as the
body, and do not re-serialise the JSON between signing and sending:

```js
const body = JSON.stringify({ city: "Lagos" });
// ...build the message with createHash("sha256").update(body).digest("hex")
await fetch(url, {
  method: "POST",
  headers: { ...creditHeaders, "Content-Type": "application/json" },
  body,
});
```

A successful spend returns the upstream's response as usual. No `402` is sent
and no x402 payment is made; one credit is taken from the balance.

### Retry safely

A nonce can be spent once. If a request times out and you are not sure it
reached the gateway, sending the **same** signed request again cannot spend a
second credit: you get `409` if the first one was spent. To make a new call,
sign again with a new nonce and a fresh timestamp.

## Common errors

Spend errors are returned before the upstream is called, as
`{ "error": "<message>" }`:

| Status | `error`                                             | Cause and fix                                                                                                                                     |
| ------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401`  | `All X-Credit-* headers are required`               | At least one `X-Credit-*` header was sent but not all four. Send all of them, or none to pay with x402 instead.                                   |
| `401`  | `Invalid credit signature: invalid_wallet`          | `X-Credit-Wallet` is not a valid Stellar public key (`G...`).                                                                                     |
| `401`  | `Invalid credit signature: invalid_timestamp`       | `X-Credit-Timestamp` is not a Unix time in seconds.                                                                                               |
| `401`  | `Invalid credit signature: expired_timestamp`       | The timestamp is outside the clock-skew window (5 minutes by default, `SIGNATURE_MAX_SKEW_MS`). Sync the clock and sign again.                    |
| `401`  | `Invalid credit signature: invalid_nonce`           | The nonce is not 16–128 characters from `A-Z a-z 0-9 . _ ~ -`.                                                                                    |
| `401`  | `Invalid credit signature: invalid_signature`       | `X-Credit-Signature` is not a base64 Ed25519 signature.                                                                                           |
| `401`  | `Invalid credit signature: signature_mismatch`      | The signed message differs from the request: check the tag, API id, method case, path, query order, body hash and the lack of a trailing newline. |
| `403`  | `This wallet is not allowed to call this API`       | The provider has denied this wallet.                                                                                                              |
| `403`  | `This API is restricted to approved wallets`        | The API has an allowlist and this wallet is not on it.                                                                                            |
| `403`  | `Daily spend limit reached for this wallet and API` | The wallet reached today's (UTC) spend limit for this API. Try again tomorrow.                                                                    |
| `409`  | `This signed credit request has already been used`  | The nonce was already spent. Sign a new request with a new nonce.                                                                                 |
| `402`  | `No prepaid call credits are available`             | The balance for this API is `0`. Buy more credits or pay for the call with x402.                                                                  |

A `402` with a `PAYMENT-REQUIRED` header and no `error` body means the request
carried no `X-Credit-*` headers at all and went to the normal x402 paywall.

## See also

- [Glossary: prepaid credit, credit spend, entitlement](GLOSSARY.md)
- [x402 payment troubleshooting](x402-payment-troubleshooting.md)

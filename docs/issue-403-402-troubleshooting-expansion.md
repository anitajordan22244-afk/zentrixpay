# Issue #403 — Add troubleshooting entry for common 402 errors

**GitHub:** [#403](https://github.com/anitajordan22244-afk/zentrixpay/issues/403)  
**Area:** `docs/x402-payment-troubleshooting.md`  
**Difficulty:** Easy  
**Labels:** `area: docs`, `type: docs`, `difficulty: easy`  
**Assignee:** @joshfatoye0011-bit  
**Due:** December 23, 2026

---

## Summary

Expand `docs/x402-payment-troubleshooting.md` with error messages and resolutions that surfaced during recent testing but are not yet documented. The file already has a solid structure — this change adds new entries to the existing **Symptom → cause → fix** section and, where appropriate, extends existing entries.

---

## Existing structure (do not break)

The file is organised as:

1. Quick checklist
2. Symptom → cause → fix entries (H3 headings)
3. Browser vs MCP / agent comparison table
4. Inspecting transactions on Stellar Explorer
5. "Still stuck?" section

New entries belong in section 2. They must follow the same heading pattern:

```
### <Short symptom description>

**Symptoms:** …
**Cause:** …
**Fix:** …
```

---

## New entries to add

The following errors were observed in testing and are not yet documented. Add each as a new H3 entry. Place them before the existing **HTTP 429** entry so the section moves from payment errors → rate/infra errors.

---

### 402 on retry with `x-payment-response: payment_already_used`

**Symptoms:** The first 402 is handled correctly, a payment is submitted, but the retry also returns 402 with error body `{"error":"payment_already_used"}`.

**Cause:** The same `X-Payment` header value was sent on two separate requests (copy-paste, retried in a loop, or a middleware that cached and replayed the header). Each x402 payment authorisation is a single-use Soroban auth entry; the facilitator rejects any attempt to reuse it.

**Fix:**
1. Never cache or replay `X-Payment` header values.
2. For every request that receives a fresh 402, sign a **new** authorisation against the current `PAYMENT-REQUIRED` payload.
3. If using `@x402/fetch`, ensure each fetch call uses the current response's payment details — do not share a single client across concurrent requests that target the same endpoint simultaneously.

---

### 402 with `x-payment-response: invalid_scheme`

**Symptoms:** Server returns 402 even when a valid-looking `X-Payment` header is present. Facilitator logs show `invalid_scheme`.

**Cause:** The payment was signed for a different x402 scheme version than the server currently advertises. The `PAYMENT-REQUIRED` header encodes the required scheme; if the client library is outdated or pinned to a different version, it may sign under the wrong scheme identifier (e.g. `exact` vs `exact/v1`).

**Fix:**
1. Decode the `PAYMENT-REQUIRED` header value (base64 JSON) and check the `scheme` field.
2. Update the x402 client library (`@x402/fetch`, `@x402/node`) to the version compatible with the server.
3. Do not hard-code the scheme in client code — always derive it from the 402 response.

---

### 402 with `x-payment-response: amount_mismatch`

**Symptoms:** Payment is submitted but the server returns 402 with `{"error":"amount_mismatch"}`.

**Cause:** The signed authorisation encodes a maximum transfer amount. If the provider changed their price between when the client fetched the 402 and when it retried, or if the client signed for a rounded/truncated amount, the facilitator rejects the mismatch.

**Fix:**
1. Always sign for the **exact** amount from the current `PAYMENT-REQUIRED` payload — do not round or truncate.
2. Never sign ahead of time; sign at the moment of retry, using the most recent 402 response.
3. If you are a provider and recently updated your price, existing in-flight payment attempts will fail once; callers simply need a fresh 402 cycle.

---

### 402 with `x-payment-response: network_mismatch`

**Symptoms:** Payment submitted; facilitator returns a network mismatch error; the signed transaction never appears on the expected Stellar testnet Explorer.

**Cause:** The signer used the wrong Stellar network passphrase. Transactions signed for mainnet are invalid on testnet and vice versa.

**Fix:**
1. Confirm the server's `NETWORK` env is `stellar:testnet`.
2. Confirm your signer is using the **testnet** passphrase: `Test SDF Network ; September 2015`.
3. For MCP agents: `createEd25519Signer` picks up `NETWORK` from the environment — ensure no mainnet override is set.
4. For Freighter: open the extension → Network → switch to **Testnet**.

---

### 402 never resolves — wallet popup blocked by browser

**Symptoms:** "Try it" in the catalog opens a wallet prompt that never completes; the browser console shows a popup blocker warning; the page eventually shows a 402.

**Cause:** The wallet-signing popup (Freighter, xBull) was blocked because it was not opened from a direct user gesture. This can happen when signing is triggered inside an async callback that the browser no longer considers user-initiated.

**Fix:**
1. Ensure the wallet connection and the signing trigger both happen synchronously within the same user-gesture handler (e.g. the button's `onClick`).
2. If the popup was blocked, allow popups for the app's origin in the browser's site settings, then retry.
3. As a workaround, use a wallet that supports in-page signing (no popup required).

---

### `PAYMENT-REQUIRED` header is missing on a 402

**Symptoms:** Server returns `HTTP 402` but no `PAYMENT-REQUIRED` header is present. The x402 client throws a parse error or falls back to treating it as a plain 402.

**Cause:** This can happen when:
- A reverse proxy (nginx, Cloudflare) strips unknown response headers.
- The route is guarded by a custom middleware that returns 402 before the x402 layer runs (e.g. a misconfigured auth check).
- The `x402` middleware is mounted after the route in the Express stack.

**Fix:**
1. Check `GET /health/ready` — if the server itself is healthy, a stripping proxy is the most likely cause.
2. Add `PAYMENT-REQUIRED` to the proxy's `proxy_pass_header` (nginx) or disable header filtering for the API origin.
3. In server code, verify `x402Middleware` is mounted **before** any route handlers that it needs to protect.
4. Test with a direct request to the server (bypassing the proxy) to confirm the header is present at source.

---

### Soroban RPC timeout during settlement causes double-402

**Symptoms:** The first attempt is charged (USDC leaves the wallet), but the server returns 402 again on the same call. Stellar Explorer shows the payment settled; the server logs show a Soroban RPC timeout error.

**Cause:** Settlement calls the Soroban RPC to submit the on-chain transfer. If the RPC times out before confirming, the server cannot verify settlement and treats the call as unpaid — even though the network already processed the transaction.

**Fix:**
1. Check `GET /health/ready` → `soroban_rpc_unavailable` indicates an RPC connectivity problem.
2. The charged transaction **is on-chain** — verify at [stellar.expert/explorer/testnet](https://stellar.expert/explorer/testnet) with the payer address.
3. Do not resubmit the same payment; the auth entry has already been consumed. Start a fresh 402 cycle.
4. If this happens repeatedly, check `SOROBAN_RPC_URL` in server config and consider pointing to a different RPC endpoint.

---

## Extending the existing "Facilitator settle errors" entry

The current entry does not mention the specific error codes returned by the facilitator. Add a **Common facilitator error codes** subsection:

```markdown
#### Common facilitator error codes

| `x-payment-response` value | Meaning |
|---|---|
| `payment_already_used` | Auth entry has already been settled; request a fresh 402 |
| `invalid_scheme` | Scheme version mismatch between client and server |
| `amount_mismatch` | Signed amount differs from the required price |
| `network_mismatch` | Transaction signed for the wrong Stellar network |
| `expired` | Auth entry ledger window has closed; sign a fresh one |
| `facilitator_error` | Internal facilitator failure; retry after a short delay |
```

---

## Files touched

| File | Change |
|---|---|
| `docs/x402-payment-troubleshooting.md` | Add the six new H3 entries listed above; extend the "Facilitator settle errors" entry with the error-code table |

No code changes are required.

---

## Acceptance criteria

- [ ] Six new H3 symptom entries are present in the **Symptom → cause → fix** section.
- [ ] All new entries placed before the existing **HTTP 429 Too Many Requests** entry.
- [ ] The "Facilitator settle errors" entry includes the error-code table.
- [ ] No existing entries are removed or reworded in a way that changes their meaning.
- [ ] `markdown-link-check` passes (no broken links added).
- [ ] Headings, bold labels, and code-block style match the rest of the file.

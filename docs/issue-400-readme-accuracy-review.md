# Issue #400 — Review README for accuracy against current main branch behavior

**GitHub:** [#400](https://github.com/anitajordan22244-afk/zentrixpay/issues/400)  
**Area:** `README.md` (with one cross-fix in `CONTRIBUTING.md`)  
**Difficulty:** Medium  
**Labels:** `area: docs`, `type: docs`, `difficulty: medium`  
**Assignee:** @jattautimothy-droid  
**Due:** December 23, 2026

---

## Summary

A claim-by-claim audit of `README.md` against the code on `main`. The core narrative (402 flow, settle-after-response, provider onboarding, local setup) and the proxy env-var table check out. The inaccuracies concentrate in three places: the HTTP API reference table (missing endpoints, understated auth requirements), the MCP tool table (a stale hand-maintained subset of a much larger generated surface), and a CONTRIBUTING claim about contract tests that cannot work. This doc records every finding with the file that proves it, and the edits that close the issue.

---

## Findings

### A. HTTP API reference table

**A1 — Missing endpoints.** The table omits routes that exist in `server/src/routes/`:

| Missing endpoint | Auth | Source |
|---|---|---|
| `GET /publishers/wallet/:address` | — | `routes/publishers.ts` |
| `GET /publishers/me` | `x-api-key` | `routes/publishers.ts` |
| `GET /publishers/me/payouts?from&to&format=json\|csv` | `x-api-key` | `routes/publishers.ts` |
| `GET /apis/:id/calls.csv?from&to` | `x-api-key` | `routes/apis.ts` |
| `POST /apis/:id/webhook/secret/rotate`, `POST /apis/:id/webhook/secret/expire` | `x-api-key` | `routes/webhooks.ts` |
| `GET /apis/:id/webhooks/deliveries`, `POST /apis/:id/webhooks/test`, `POST /apis/:id/webhooks/deliveries/:deliveryId/redeliver` | `x-api-key` | `routes/webhooks.ts` |
| `GET /health`, `GET /health/ready` | — | `routes/health.ts` |
| `GET /metrics` | bearer/`?token=` when `METRICS_TOKEN` is set, else 404 | `routes/metrics.ts`, `config.ts` |
| `GET /openapi.json`, `GET /docs` | — | `routes/docs.ts` |

Add these rows (grouped health/metrics/docs can be one compact block). Keep the table honest about `GET /metrics` being disabled unless `METRICS_TOKEN` is set.

**A2 — Auth column understates signature requirements.** Two listed endpoints also require the HMAC request signature (`X-Timestamp` + `X-Signature`, with `Idempotency-Key` folded into the canonical string — see `server/src/middleware/requestSignatureAuth.ts` and `docs/request-signature.md`):

- `POST /publishers/me/rotate-key` — chain is `apiKeyAuth, requestSignatureAuth`.
- `DELETE /apis/:id` — same chain.

Update those rows' Auth cells (e.g. `x-api-key + HMAC request signature`) and link `docs/request-signature.md`. The `PATCH /apis/:id` row's payee-signature note (`X-Payee-Timestamp`/`X-Payee-Signature` when changing the payee wallet) is accurate and stays.

**A3 — Catalog query parameters incomplete.** The row shows `GET /apis?q=&tag=&limit=&offset=`. `apiCatalogQuerySchema` (`server/src/schemas/requests.ts`) also accepts `sort` (`newest` | `price_asc` | `price_desc` | `popular`, default `newest`), repeatable `tag` params with AND semantics, and bounded `limit`/`offset`. Extend the row, e.g. `GET /apis?q=&tag=&sort=&limit=&offset=`.

**A4 — Idempotency-Key replay is undocumented.** Paid proxy calls accept an `Idempotency-Key` header: completed charged responses are replayed with `Idempotent-Replayed: true` instead of charging again; conflicts return `409` (and the OpenAPI document declares `IdempotencyConflict`/`IdempotencyMismatch`). See `server/src/routes/apis.ts` (`proxyIdempotency`) and `server/src/openapi.ts`. Add a row or a short paragraph under the callers section. This is also the code documented by issue #397.

**A5 — Superset note.** The table is explicitly a curated subset; add one sentence pointing to `GET /openapi.json` (served by the deployment itself) as the exhaustive reference, so future endpoint additions stop generating review debt like this issue.

### B. MCP server section

**B1 — Tool table is a stale subset.** README lists 12 tools. The server advertises **30** tools, and the authoritative list is generated — `docs/mcp-tool-reference.md` is produced from `mcp/src/tools.ts` (`pnpm --filter @zentrixpay/mcp generate-tool-docs`; `mcp/src/toolSurface.ts` exists precisely because a hand-maintained copy drifted from the implementation). Tools missing from the README table include `zentrixpay_wallet_info` siblings (`zentrixpay_import_wallet`, `zentrixpay_repair_sponsored_account`), the profile tools (`zentrixpay_use_profile`, `zentrixpay_list_profiles`, `zentrixpay_switch_network_profile`), `zentrixpay_rotate_publisher_key`, `zentrixpay_export_receipts`, `zentrixpay_metrics`, `zentrixpay_client_config`, `zentrixpay_verify_install`, `zentrixpay_mainnet_banner`, `zentrixpay_reset`, and the registry/on-chain tools.

Fix: keep the README table as a curated highlight if desired, but (1) state that it is a subset of the full generated reference, (2) name the count source ("every tool the server advertises — see the generated [tool reference](docs/mcp-tool-reference.md)"), and (3) drop any row whose name no longer exists in `mcp/src/tools.ts` after re-checking. Do not hand-copy all 30 descriptions into the README — that recreates the drift `toolSurface.ts` was written to prevent.

**B2 — Verified rows.** The following README rows remain accurate and can stay verbatim: `zentrixpay_setup_wallet`, `zentrixpay_wallet_info`, `zentrixpay_list_apis`, `zentrixpay_api_info`, `zentrixpay_call`, `zentrixpay_register`, `zentrixpay_register_api`, `zentrixpay_update_api`, `zentrixpay_verify_api_ownership`, `zentrixpay_my_apis`, `zentrixpay_api_stats`, `zentrixpay_purchase_history`.

**B3 — Auto-pay ceiling text.** The paragraph's claims (`ZENTRIXPAY_MAX_AUTO_PAY_USDC` default 10 USDC, `confirmMainnet: true` / `ZENTRIXPAY_ALLOW_MAINNET=1` on mainnet) match the tool descriptions and `mcp/src/envReference.ts`; keep.

### C. Local setup, env vars, and status table (verified, keep)

The following were checked and are accurate — record them as verified so the next audit can skip them:

- Script names (`pnpm db:migrate`, `pnpm mock-upstream`, `pnpm seed`, `pnpm dev:server`, `pnpm dev:web`) all exist in the root `package.json`.
- Node 20+ / pnpm 10 prerequisites match `engines.node` (`>=20`) and `packageManager` (`pnpm@10.28.2`).
- Every proxy env row matches `server/src/config.ts`: `UPSTREAM_SECRET_KEY` (64 hex, optional, gates storing secret headers), `PROXY_MAX_REQUEST_BODY` `5mb`, `PROXY_MAX_RESPONSE_BYTES` `10485760`, `PROXY_DEFAULT_TIMEOUT_MS` `15000`, `PROXY_MAX_TIMEOUT_MS` `25000`, `PROXY_ALLOW_PRIVATE_UPSTREAMS` `false`.
- `FACILITATOR_URL` default `https://www.x402.org/facilitator` matches `config.ts`.
- The status-table doc links resolve: `docs/provider-quickstart.md`, `docs/curl-402-walkthrough.md`, `docs/paid-call-pricing.md`, `docs/api-prepaid-credits.md`, `docs/mcp-api-credits-and-passes.md`, `docs/api-call-retention.md`, `docs/api-examples.md`, `docs/architecture.md`, `docs/webhook-signatures.md`, `docs/operator-runbook.md`, `docs/api-call-recovery.md`, `docs/local-setup.md`, `docs/mcp-pay-per-call.md`, `docs/mcp-tool-reference.md`, `docs/mainnet-deployment-checklist.md`, and ADRs `0001`, `0005`, `0006` all exist under `docs/` and `docs/adr/`.
- Optional improvement (not a correction): mention the `UPSTREAM_SECRET_KEYS` rotation ring as the preferred alternative to the single `UPSTREAM_SECRET_KEY`, linking `docs/server-env.md`.

### D. Cross-file inaccuracies surfaced by the audit

**D1 — CONTRIBUTING contract-test claim.** `CONTRIBUTING.md` instructs `pnpm --filter contract test` and describes every top-level directory as a pnpm package with its own `package.json`. `contract/` is a Cargo workspace with no `package.json`; the working command is the root wrapper `pnpm contract:test`. Fix the line in `CONTRIBUTING.md` (or land it together with issue #402's dedicated section — coordinate in the PRs so both don't edit the same paragraph blind).

**D2 — GLOSSARY anchor.** The intro links `[x402 protocol](docs/GLOSSARY.md#x402)`. In `docs/GLOSSARY.md` the term is a bolded entry under the `## X` heading, not its own heading, so the `#x402` anchor does not resolve on GitHub. Fix by linking the file without the fragment (`docs/GLOSSARY.md`) or by giving the term a heading-level anchor in the glossary; prefer the simpler README-side change.

**D3 — Project structure blurb.** `packages/` is described as "Shared Stellar network and registry client"; it also contains `@zentrixpay/client` and `@zentrixpay/mcp` shared packages. Reword to "shared workspace packages (Stellar network config, registry client, shared client utilities)" or list the three names.

---

## Edits to make

1. README API reference: add rows A1; fix auth cells A2; extend the catalog row A3; add the Idempotency-Key paragraph A4; add the openapi.json superset pointer A5.
2. README MCP section: apply B1 (subset framing + generated-reference link + prune stale rows), keep B2/B3.
3. Apply D2 (anchor) and D3 (structure blurb) in README.
4. Apply D1 in `CONTRIBUTING.md` (or defer to #402's PR — note in the PR description which file each change landed in).
5. Leave section C untouched apart from the optional `UPSTREAM_SECRET_KEYS` mention.

---

## Implementation notes

- **Proof-required discipline.** Every edit in this doc cites the file that justifies it; when making the edits, keep a one-line pointer to that source in the PR description so reviewers can verify without re-doing the audit.
- **Do not regenerate the MCP table into README.** The generated reference is `docs/mcp-tool-reference.md`; the README should reference it, not duplicate it (see `mcp/src/toolSurface.ts`'s history for why duplication drifts).
- **Link checks.** Run `pnpm docs:links` after editing; it validates relative links (add `docs/mcp-tool-reference.md`, `docs/request-signature.md`, `docs/server-env.md` if newly referenced).
- **Scope guard.** This issue is accuracy, not rewrite: keep tone, structure, and the status table's issue links intact.

---

## Files touched

| File | Change |
|---|---|
| `README.md` | Endpoint-table additions/auth fixes, catalog query params, Idempotency-Key note, MCP subset framing + generated-reference link, GLOSSARY anchor fix, packages blurb |
| `CONTRIBUTING.md` | Replace `pnpm --filter contract test` with `pnpm contract:test` (unless already landed via #402) |

No code changes are required.

---

## Acceptance criteria

- [ ] Every endpoint in `server/src/routes/*.ts` is either listed in the README table or covered by the explicit openapi.json superset note.
- [ ] `rotate-key` and `DELETE /apis/:id` rows state the HMAC signature requirement and link `docs/request-signature.md`.
- [ ] The catalog row includes `sort` and documents repeatable/ANDed `tag`.
- [ ] The Idempotency-Key replay behavior for paid calls is described, matching `openapi.ts`'s `IdempotentReplayed`/`409` declarations.
- [ ] The MCP section frames its table as a subset and links the generated `docs/mcp-tool-reference.md`; no tool name appears in README that is absent from `mcp/src/tools.ts`.
- [ ] The `docs/GLOSSARY.md#x402` fragment issue is resolved.
- [ ] No incorrect `pnpm --filter contract test` instruction remains in `CONTRIBUTING.md`.
- [ ] `pnpm docs:links` passes.

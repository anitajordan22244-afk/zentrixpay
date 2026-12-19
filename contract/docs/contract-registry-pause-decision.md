# Vault registry: emergency pause decision

Issue #109 asked whether the `vault-registry` Soroban contract needs an
admin-controlled pause on write paths. This document records the architecture
spike and the resulting decision: on-chain pause **is** implemented in
`vault-registry` (admin-controlled, instance-storage flags, `ContractPaused` on
write paths). The decision is scoped to `vault-registry`; the `api-registry`
contract does **not** implement pause.

## Trust model (current)

The registry is a **public, creator-scoped catalog** with an admin pause switch:

- **Reads** (`get`, `exists`, `list`, `count`, `is_paused`, `pause_until`) are
  open to anyone — that is the product goal (transparent on-chain source of
  truth). Reads are unaffected while the contract is paused.
- **Writes** (`register`, `set_price`, `update_metadata`, `transfer_ownership`,
  `set_listed`, `delist`) require `creator.require_auth()` on the recorded owner
  and additionally fail with `ContractPaused` while the contract is paused.
- **Admin controls** (`set_paused`, `set_paused_until`) require admin auth and
  are the only paths that mutate the pause state.
- **Payments** run through x402 + USDC SAC; they do not flow through this
  contract. Pausing registry writes does not stop settlement or content
  delivery paths that do not touch the contract.

The server is a convenience layer (unsigned XDR builder, API, reconciliation) but
is not required for reads; creators sign registration and updates directly.
=======

## What pause adds (as implemented)

The implemented pause design introduces:

- Instance storage: `admin: Address`, `Paused: bool`, `PauseUntil: u64`
- Admin auth (`require_auth`) on `set_paused` and `set_paused_until`
- `is_paused` / `pause_until` read helpers (open to anyone)
- A `ContractPaused` error returned by every write path while paused
- Event emissions on pause state changes
- TTL bumping for the pause-related instance storage entries
- Scheduled pause expiry: `set_paused_until(until)` pauses writes until the
  ledger timestamp reaches `until`, after which writes resume automatically

That introduces a **new trusted party** (admin) with unilateral ability to freeze
all creator mutations globally. It is appropriate when the contract custodies funds,
enforces compliance gates, or must halt an active exploit in a single shared pool.
=======

## Evaluation

| Criterion | Assessment |
|-----------|--------------|
| Funds at risk in contract | No — registry stores metadata only |
| Need to halt payments | No — payments are off-contract (x402) |
| Per-resource abuse | Handled by creator auth + delist; global pause available as a stop-gap |
| Operational incident | Admin can pause all writes via `set_paused` / `set_paused_until`; reads stay available; scheduled expiry limits blast radius |
| Backward compatibility | Admin + pause changes trust assumptions for integrators; write paths now return `ContractPaused` |
| Complexity / audit surface | Added admin key, pause flags, events, TTL bumps, and expiry logic — accepted for operational control |
=======

## Alternatives considered

1. **Creator-only delist** (already shipped): owners can hide listings without
   platform intervention.
2. **Off-chain registry reads during incident**: API can stop building/registering
   txs without a contract upgrade.
3. **New contract deployment**: Stellar upgrades are contract-ID migrations;
   a breaking policy change is clearer as a new deployment than a hidden admin.

## Decision

**On-chain pause is implemented** for `vault-registry` (admin-controlled).

Implementation summary:

- `set_paused(paused: bool)` and `set_paused_until(until: u64)` require admin
  auth and update instance-storage `Paused` / `PauseUntil` flags.
- `is_paused()` and `pause_until()` expose the current pause state to anyone.
- All write methods (`register`, `set_price`, `update_metadata`,
  `transfer_ownership`, `set_listed`, `delist`) return `ContractPaused` while
  the contract is paused.
- Reads (`get`, `exists`, `list`, `count`) are unaffected while paused.
- Pause state changes emit events; pause-related instance storage entries have
  their TTL bumped.
- `set_paused_until` schedules automatic expiry: writes resume once the ledger
  timestamp passes `until`.

Implementation implications:

- A new admin trust assumption is introduced: the admin can freeze all creator
  mutations globally.
- Integrators must handle the `ContractPaused` error on write paths.
- Pause state is instance storage, so it is shared across all registry entries.
- Scheduled expiry bounds the duration of an incident pause without requiring a
  follow-up transaction.

Scope: this decision applies to `vault-registry` only. The `api-registry`
contract does not implement pause.
=======

## Revisit if

- The contract begins custoding value or enforcing mandatory compliance hooks.
- The admin trust model is revised (e.g. multisig or governance-controlled admin).
- `api-registry` needs pause parity with `vault-registry`.
- Incident data shows pause is insufficient and per-entry controls are required.
=======

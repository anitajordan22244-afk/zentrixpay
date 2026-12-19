# Memo Hash Behavior

This document describes how memo hashes are handled by the contract, and what integrators must supply and expect when using the memo-related entry points.

## Overview

The contract does **not** accept raw memo text. Instead, callers must supply a **precomputed 32-byte digest** (for example, a SHA-256 hash of the memo content) at registration time. The contract stores this digest verbatim and exposes it for later reads. This keeps on-chain storage fixed-size and avoids any hashing or text-encoding logic inside the contract.

## What Callers Must Supply

- A **precomputed 32-byte digest**, not raw memo text.
- The digest must be **exactly 32 bytes**. Any other length is rejected.
- The contract performs **no hashing** and **no validation of the digest's contents** — it treats the 32 bytes as opaque. Callers are responsible for computing the digest consistently (e.g., `SHA-256(memo_bytes)`) so off-chain readers can verify it.

## Encoding and Length Constraints

- Length: **exactly 32 bytes**. Shorter or longer inputs fail with an error (see [Error Cases](#error-cases)).
- Encoding: the digest is passed and stored as raw bytes (`Bytes`/`BytesN<32>`). There is no hex or base64 decoding performed by the contract; if your client represents the digest as a hex string, decode it to 32 raw bytes before calling.
- Zero-length or empty memos are not representable as a memo hash; callers that have no memo should omit the memo argument (or pass the digest of an empty string, if that is your convention — the contract does not distinguish).

## Storage and Access

### `register_with_memo`

Registers an entry together with a memo hash.

- **Inputs:** the registration payload plus the 32-byte memo digest.
- **Behavior:** stores the digest alongside the registration record. The digest is persisted exactly as supplied.
- **Events:** emits a `regmemo` event containing the registration identifier and the memo hash (see below).

### `get_memo_hash`

Reads the memo hash associated with a registration.

- **Inputs:** the registration identifier.
- **Returns:** the stored 32-byte digest.
- **Errors:** fails if the registration does not exist, or if the registration was created without a memo hash.

## The `regmemo` Event

When `register_with_memo` succeeds, the contract emits a `regmemo` event. Integrators indexing memo registrations should listen for this event to capture the association between a registration and its memo hash without needing to call `get_memo_hash` for every record.

## Immutability Across Mutations

The memo hash is **immutable** once set at registration:

- Subsequent mutations to the registration (updates, status changes, transfers, etc.) do **not** modify or clear the memo hash.
- There is no entry point to update or delete a memo hash after registration. To change a memo, a new registration must be created.
- Reads via `get_memo_hash` always return the digest supplied at registration time.

## Error Cases

| Condition | Result |
| --- | --- |
| Memo digest length is not exactly 32 bytes | Error (invalid memo hash length) |
| `get_memo_hash` called for a non-existent registration | Error (not found) |
| `get_memo_hash` called for a registration created without a memo | Error (no memo hash) |
| Digest contents are not a valid hash of any known memo | **Not detected** — the contract treats the digest as opaque |

## Integrator Checklist

1. Compute the memo digest off-chain (e.g., SHA-256 over the memo bytes).
2. Ensure the digest is exactly 32 raw bytes before calling `register_with_memo`.
3. Index `regmemo` events to track memo associations.
4. Use `get_memo_hash` to retrieve the digest for a given registration.
5. Do not expect the memo hash to change after registration.

## Tests

Behavior described here is covered by `test/memo_hash.rs`, including length validation, storage/read round-trips, the `regmemo` event, immutability across mutations, and error cases.
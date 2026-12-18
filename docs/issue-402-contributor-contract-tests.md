# Issue #402 — Add contributor guide section on running contract tests

**GitHub:** [#402](https://github.com/anitajordan22244-afk/zentrixpay/issues/402)  
**Area:** `CONTRIBUTING.md`  
**Difficulty:** Easy  
**Labels:** `area: docs`, `type: docs`, `difficulty: easy`  
**Assignee:** @jattautimothy-droid  
**Due:** December 23, 2026

---

## Summary

`CONTRIBUTING.md` documents test running for the TypeScript packages but says nothing about the Soroban contracts, and its generic instruction `pnpm --filter contract test` cannot work: `contract/` is a Cargo workspace with no `package.json`, so pnpm has no package named `contract` to filter. The root `package.json` carries the correct wrappers (`contract:test`, `contract:build`). This task adds a dedicated **Running contract tests** section to `CONTRIBUTING.md` and fixes the incorrect filter line, so a contributor touching `contract/` knows the toolchain, commands, and CI expectations.

---

## Background

### How contract tests actually run

- **Workspace layout.** `contract/Cargo.toml` is a Cargo workspace (`members = ["contracts/*"]`) holding `contracts/vault-registry` and `contracts/api-registry`. There is no `contract/package.json`.
- **Root wrappers** (root `package.json`): `pnpm contract:test` → `cargo test --manifest-path contract/Cargo.toml`; `pnpm contract:build` → `stellar contract build --manifest-path contract/Cargo.toml`; `pnpm contract:bindings` → `node scripts/generate-bindings.mjs`.
- **Direct commands.** From `contract/`: `cargo test`, `cargo fmt --check`, `stellar contract build --manifest-path Cargo.toml --optimize`.
- **Per-crate Makefile** (`contract/contracts/vault-registry/Makefile`): `make test` (build + cargo test), `make footprint` (prints the storage-footprint report; the same test enforces per-entry budgets during `make test`), and `make preflight` — the one-step mirror of CI: `cargo test`, optimized build with the 114,688-byte WASM budget check, then the `no_std` build check.
- **Test layout.** Tests are `#[cfg(test)]` Soroban tests running against the in-memory `Env` (`env.mock_all_auths()`). `vault-registry` keeps its suite in `src/test.rs` plus per-topic modules under `src/test/` (e.g. `payments.rs`, `payment_idempotency.rs`, `leases.rs`, `tags.rs`, `cursor_paging.rs`, `storage_footprint.rs`, `lifecycle_roles.rs`, `schema_registry.rs`, and proptest-driven `properties_events.rs` with regressions persisted under `proptest-regressions/`). `api-registry` keeps its suite in `src/test.rs`.
- **CI** (`.github/workflows/contract-ci.yml`, required by the `Protect main` ruleset): `cargo fmt --check`; optimized wasm build with the 112 KB size budget plus a baseline/trend check; `cargo test`; `make footprint`; and a `no_std` compatibility build for both wasm targets.

### Toolchain prerequisites

- Rust stable via rustup, with the `wasm32-unknown-unknown` and `wasm32v1-none` targets and the `rust-src` component (`rustup target add wasm32-unknown-unknown wasm32v1-none; rustup component add rust-src`).
- `rustfmt` (ships with the toolchain; needed for `cargo fmt --check`).
- The Stellar CLI (`stellar`) for `stellar contract build`; CI installs it from the official install script.
- Cargo itself; no Node toolchain is needed to run the tests.

---

## Section to add to `CONTRIBUTING.md`

Insert a new `## Running contract tests` section immediately after the existing `## Running tests` section, before `## Finding and picking up issues`. Suggested content:

```markdown
## Running contract tests

The Soroban contracts under `contract/` are a Cargo workspace, not a pnpm
package, so they are tested with Cargo rather than `pnpm --filter`. Prefer the
root wrappers, which work from anywhere in the repo:

```bash
pnpm contract:test    # cargo test --manifest-path contract/Cargo.toml
pnpm contract:build   # optimized wasm build (stellar CLI required)
```

Or run Cargo directly from `contract/`:

```bash
cd contract
cargo test
cargo fmt --check
```

You will need Rust (stable) with the wasm targets, and the Stellar CLI for
builds:

```bash
rustup target add wasm32-unknown-unknown wasm32v1-none
rustup component add rust-src
```

### What the test suite looks like

Contract tests are `#[cfg(test)]` Soroban tests that run against the in-memory
`Env` with mocked authorizations (`env.mock_all_auths()`). The
`vault-registry` suite lives in `contracts/vault-registry/src/test.rs` plus
per-topic modules under `src/test/` (payments, leases, tags, paging, storage
footprint, and property-based tests whose regressions are committed under
`proptest-regressions/`). `api-registry` keeps its suite in
`contracts/api-registry/src/test.rs`.

### Pre-deploy preflight

`cd contract/contracts/vault-registry && make preflight` runs everything CI
enforces in one step: the full test suite, the optimized wasm build against
the size budget, and the `no_std` compatibility check. Run it before opening a
PR that changes the contract — the same checks gate merging to `main`
(`.github/workflows/contract-ci.yml`).

See `contract/README.md` for the contract surface and
`contract/docs/contract-upgrade-checklist.md` before preparing an upgrade.
```

### Fix the existing inaccurate lines

In `## Package layout` and `## Running tests`:

1. The package-layout table row for `contract/` says it is "its own package with its own package.json" by implication of the paragraph below it ("Each directory is its own package with its own package.json, scripts, and tests"). Amend that paragraph to carve out the exception: `contract/` is a Rust/Cargo workspace tested with Cargo (see the new section), while `server/`, `web/`, `mcp/` and `packages/*` are pnpm packages.
2. Replace `pnpm --filter contract test` in the per-package examples with the correct wrappers:

```bash
pnpm --filter @zentrixpay/server test
pnpm --filter @zentrixpay/web test
pnpm --filter @zentrixpay/mcp test
pnpm contract:test   # Soroban contracts — see "Running contract tests"
```

Note the filters use the package **names** (`@zentrixpay/server`, …), not the directory names (`server`, …), which is what makes the `contract` filter line fail twice over.

3. In "Before opening a pull request", extend the sentence to cover contracts: run the tests for every package **and** `pnpm contract:test` when `contract/` changed.

---

## Implementation notes

- **Keep the guide honest about cost.** Mention that a first `cargo test` compiles the workspace and Soroban SDK, so it can take several minutes; the Cargo target cache makes later runs fast.
- **Windows contributors.** The Makefile targets (`make preflight`) assume a POSIX shell and GNU `stat`; on Windows, run the underlying commands (`cargo test`, `stellar contract build --manifest-path Cargo.toml --optimize`, `cargo build --release --target wasm32-unknown-unknown --no-default-features`) directly rather than through `make`. A one-line note in the section covers this.
- **Do not duplicate the upgrade checklist.** Link `contract/docs/contract-upgrade-checklist.md` and `contract/docs/contract-storage-footprint.md` instead of restating deployment steps; this section is about *running tests*, not shipping an upgrade.
- **Link hygiene.** Verify the new relative links resolve from the repo root (`CONTRIBUTING.md` links use paths like `contract/README.md`); `pnpm docs:links` (markdown-link-check) must stay green.

---

## Files touched

| File | Change |
|---|---|
| `CONTRIBUTING.md` | Add the `## Running contract tests` section; replace `pnpm --filter contract test` with the real commands; carve out the `contract/` exception in the package-layout paragraph; mention contract tests in the pre-PR checklist |

No code changes are required.

---

## Acceptance criteria

- [ ] `CONTRIBUTING.md` contains a dedicated contract-tests section covering the root wrappers, direct Cargo commands, toolchain prerequisites, the test-suite layout, and `make preflight`.
- [ ] No occurrence of `pnpm --filter contract test` remains; package filters use real package names (`@zentrixpay/server`, etc.).
- [ ] The package-layout text states plainly that `contract/` is a Cargo workspace, not a pnpm package.
- [ ] The pre-PR checklist tells contract contributors to run `pnpm contract:test`.
- [ ] The Windows note about Makefile targets is present.
- [ ] `pnpm docs:links` passes with the new links.

# Draft work plan: #463 and #464

Implementation is pending. This document is a planning placeholder, not a completed fix.

## #463 — Server type checking
- [ ] Resolve remaining server type errors.
- [ ] Confirm `pnpm --filter @zentrixpay/server typecheck` passes.
- [ ] Configure the typecheck job as a required check after it passes.

## #464 — Delivery log persistence
- [ ] Read charged-call delivery status, attempts and last error from the durable delivery table.
- [ ] Include test pings in the delivery log.
- [ ] Re-queue an outbox row for redelivery.
- [ ] Test that charged-call deliveries remain visible after restart.

## Validation
- [ ] Run relevant tests.
- [ ] Review changes before marking this PR ready.

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Structured log fields for payment verify/settle outcomes (#419).
 *
 * Every settlement log line carries the same field names so dashboards and
 * alerts can rely on them:
 *
 * | Field               | Meaning                                                    |
 * | ------------------- | ---------------------------------------------------------- |
 * | `event`             | `x402_settle`, `x402_verify` or `payment_settlement_outcome` |
 * | `outcome`           | `settled` / `rejected` / `error` (facilitator) or `charged` / `not_charged` (call) |
 * | `apiId`             | API being paid for, when known                             |
 * | `requestId`         | Added by `getLogger()` from the request context            |
 * | `network`           | x402 network, e.g. `stellar:testnet`                       |
 * | `success`           | Facilitator `success` / `isValid` flag                     |
 * | `errorReason`       | Facilitator's machine-readable reason, never free text     |
 * | `transaction`       | Settlement transaction hash (public on-chain)              |
 * | `facilitatorStatus` | HTTP status of a failed facilitator call                   |
 * | `reason`            | Outage class from `classifyFacilitatorError`               |
 *
 * Never logged: the payment payload or signature, authorization fields,
 * the payer address, facilitator `errorMessage` text and raw error messages
 * (the x402 client embeds an excerpt of the facilitator response body in
 * them, which can echo payment data).
 */

const paymentContext = new AsyncLocalStorage<{ apiId: string }>();

/** Runs `fn` with `apiId` available to facilitator logs started inside it. */
export function runWithPaymentLogContext<T>(apiId: string, fn: () => T): T {
  return paymentContext.run({ apiId }, fn);
}

/** The API id of the payment being processed in this async context, if any. */
export function paymentLogApiId(): string | undefined {
  return paymentContext.getStore()?.apiId;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function withoutUndefined<T extends Record<string, unknown>>(fields: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

/** Safe fields from a facilitator settle response. */
export function settleResultFields(result: unknown): Record<string, unknown> {
  const r = (result ?? {}) as Record<string, unknown>;
  const success = typeof r.success === "boolean" ? r.success : undefined;
  return withoutUndefined({
    outcome: success === false ? "rejected" : "settled",
    success,
    errorReason: stringField(r.errorReason) ?? stringField(r.error),
    transaction: stringField(r.transaction) ?? stringField(r.txHash),
  });
}

/** Safe fields from a facilitator verify response. */
export function verifyResultFields(result: unknown): Record<string, unknown> {
  const r = (result ?? {}) as Record<string, unknown>;
  const valid =
    typeof r.isValid === "boolean" ? r.isValid : typeof r.valid === "boolean" ? r.valid : undefined;
  return withoutUndefined({
    outcome: valid === false ? "rejected" : "ok",
    success: valid,
    errorReason: stringField(r.invalidReason) ?? stringField(r.errorReason),
  });
}

/** Safe fields from an error thrown by a facilitator call. */
export function facilitatorErrorFields(err: unknown): Record<string, unknown> {
  const e = (err ?? {}) as Record<string, unknown>;
  const message = err instanceof Error ? err.message : "";
  const status =
    typeof e.statusCode === "number"
      ? e.statusCode
      : Number(/failed \((\d{3})\)/.exec(message)?.[1]) || undefined;
  return withoutUndefined({
    outcome: "error",
    errorName: err instanceof Error ? err.name : typeof err,
    errorReason: stringField(e.errorReason) ?? stringField(e.invalidReason),
    facilitatorStatus: status,
  });
}

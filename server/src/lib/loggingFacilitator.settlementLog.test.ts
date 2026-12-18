import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Issue #419: settlement success/failure logs share consistent structured
// fields (apiId, requestId, facilitator result) and never carry payment data.

const { mockVerify, mockSettle, logs } = vi.hoisted(() => ({
  mockVerify: vi.fn(),
  mockSettle: vi.fn(),
  logs: [] as { level: string; fields: Record<string, unknown>; msg: string }[],
}));

vi.mock("@x402/core/server", () => ({
  HTTPFacilitatorClient: class {
    url = "https://facilitator.test";
    verify = mockVerify;
    settle = mockSettle;
    getSupported = vi.fn();
  },
}));

vi.mock("./logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./logger.js")>();
  const record = (level: string) => (fields: Record<string, unknown>, msg: string) =>
    logs.push({ level, fields: { ...fields, requestId: actual.getRequestId() }, msg });
  return {
    ...actual,
    getLogger: () => ({ info: record("info"), warn: record("warn"), error: record("error") }),
  };
});

import { createLoggingFacilitatorClient } from "./loggingFacilitator.js";
import { runWithRequestContext } from "./logger.js";
import {
  facilitatorErrorFields,
  runWithPaymentLogContext,
  settleResultFields,
  verifyResultFields,
} from "./settlementLog.js";

const SECRET_SIGNATURE = "SIGNATURE-abc123-secret";
const PAYER = "GPAYERADDRESSSHOULDNOTBELOGGED";
const payload = {
  x402Version: 2,
  payload: { signature: SECRET_SIGNATURE, authorization: { from: PAYER } },
} as unknown as PaymentPayload;
const requirements = { network: "stellar:testnet" } as unknown as PaymentRequirements;

function settleInContext() {
  const client = createLoggingFacilitatorClient("https://facilitator.test");
  return runWithRequestContext("req-419", () =>
    runWithPaymentLogContext("api_419", () => client.settle(payload, requirements)),
  );
}

function settleLogs() {
  return logs.filter((l) => l.fields.event === "x402_settle");
}

function expectNoPaymentData() {
  const text = JSON.stringify(logs);
  expect(text).not.toContain(SECRET_SIGNATURE);
  expect(text).not.toContain(PAYER);
}

describe("settlement logs (#419)", () => {
  beforeEach(() => {
    logs.length = 0;
    mockSettle.mockReset();
    mockVerify.mockReset();
  });

  it("logs a successful settlement with apiId, requestId, network and transaction", async () => {
    mockSettle.mockResolvedValue({
      success: true,
      transaction: "tx-hash-1",
      network: "stellar:testnet",
      payer: PAYER,
    });

    await settleInContext();

    const [start, complete] = settleLogs();
    expect(start.fields).toMatchObject({
      event: "x402_settle",
      phase: "start",
      apiId: "api_419",
      requestId: "req-419",
      network: "stellar:testnet",
    });
    expect(complete.level).toBe("info");
    expect(complete.fields).toEqual({
      event: "x402_settle",
      phase: "complete",
      apiId: "api_419",
      requestId: "req-419",
      network: "stellar:testnet",
      outcome: "settled",
      success: true,
      transaction: "tx-hash-1",
    });
    expectNoPaymentData();
  });

  it("logs a rejected settlement at warn with the facilitator errorReason only", async () => {
    mockSettle.mockResolvedValue({
      success: false,
      errorReason: "insufficient_funds",
      errorMessage: `payer ${PAYER} has no balance`,
      transaction: "",
      network: "stellar:testnet",
      payer: PAYER,
    });

    await settleInContext();

    const complete = settleLogs()[1];
    expect(complete.level).toBe("warn");
    expect(complete.fields).toMatchObject({
      outcome: "rejected",
      success: false,
      errorReason: "insufficient_funds",
      apiId: "api_419",
      requestId: "req-419",
    });
    expect(complete.fields.transaction).toBeUndefined();
    expect(complete.fields.errorMessage).toBeUndefined();
    expectNoPaymentData();
  });

  it("logs a facilitator HTTP failure with status and outage class, not the raw message", async () => {
    mockSettle.mockRejectedValue(
      new Error(`Facilitator settle failed (502): {"payload":{"signature":"${SECRET_SIGNATURE}"}}`),
    );

    await expect(settleInContext()).rejects.toThrow();

    const error = settleLogs()[1];
    expect(error.level).toBe("error");
    expect(error.fields).toMatchObject({
      event: "x402_settle",
      phase: "error",
      outcome: "error",
      apiId: "api_419",
      requestId: "req-419",
      network: "stellar:testnet",
      reason: "facilitator_5xx",
      facilitatorStatus: 502,
      errorName: "Error",
    });
    expect(error.fields.err).toBeUndefined();
    expectNoPaymentData();
  });

  it("logs a typed SettleError with its errorReason", async () => {
    const err = Object.assign(new Error(`invalid_payload: ${PAYER}`), {
      name: "SettleError",
      statusCode: 400,
      errorReason: "invalid_payload",
      payer: PAYER,
    });
    mockSettle.mockRejectedValue(err);

    await expect(settleInContext()).rejects.toBe(err);

    expect(settleLogs()[1].fields).toMatchObject({
      outcome: "error",
      errorName: "SettleError",
      errorReason: "invalid_payload",
      facilitatorStatus: 400,
    });
    expectNoPaymentData();
  });

  it("omits apiId outside a payment context instead of logging a placeholder", async () => {
    mockSettle.mockResolvedValue({ success: true, transaction: "tx" });
    const client = createLoggingFacilitatorClient("https://facilitator.test");

    await client.settle(payload, requirements);

    expect("apiId" in settleLogs()[1].fields).toBe(false);
  });

  it("uses the same field names for verify outcomes", async () => {
    mockVerify.mockResolvedValue({
      isValid: false,
      invalidReason: "invalid_signature",
      payer: PAYER,
    });
    const client = createLoggingFacilitatorClient("https://facilitator.test");

    await runWithRequestContext("req-v", () =>
      runWithPaymentLogContext("api_v", () => client.verify(payload, requirements)),
    );

    const complete = logs.find(
      (l) => l.fields.event === "x402_verify" && l.fields.phase === "complete",
    );
    expect(complete?.fields).toMatchObject({
      apiId: "api_v",
      requestId: "req-v",
      outcome: "rejected",
      success: false,
      errorReason: "invalid_signature",
    });
    expectNoPaymentData();
  });
});

describe("settlementLog field helpers (#419)", () => {
  it("settleResultFields keeps only safe fields", () => {
    expect(
      settleResultFields({
        success: true,
        transaction: "tx",
        payer: PAYER,
        errorMessage: "free text",
        extensions: { secret: 1 },
      }),
    ).toEqual({ outcome: "settled", success: true, transaction: "tx" });
  });

  it("verifyResultFields maps the legacy `valid` flag", () => {
    expect(verifyResultFields({ valid: true })).toEqual({ outcome: "ok", success: true });
  });

  it("facilitatorErrorFields handles non-Error rejections", () => {
    expect(facilitatorErrorFields("boom")).toEqual({ outcome: "error", errorName: "string" });
  });
});

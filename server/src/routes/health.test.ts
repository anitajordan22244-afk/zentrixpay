import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

// Issue #136: readiness responses expose stable error codes only; the raw
// dependency error (which may embed connection strings) goes to server logs.

const { mockExecute, mockGetHealth, mockWarn, mockConfig, lifecycleState } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockGetHealth: vi.fn(),
  mockWarn: vi.fn(),
  mockConfig: {
    SOROBAN_RPC_URL: "https://rpc-internal.example:8000/soroban",
    FACILITATOR_URL: "https://facilitator.internal.example/x402",
    FACILITATOR_HEALTH_TIMEOUT_MS: 100,
    READINESS_REQUIRE_FACILITATOR: true,
  },
  lifecycleState: { accepting: true },
}));

vi.mock("../db/client.js", () => ({ db: { execute: mockExecute } }));
vi.mock("../config.js", () => ({ config: mockConfig }));

// The facilitator probe uses global fetch; default it to healthy.
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);
vi.mock("@stellar/stellar-sdk", () => ({
  rpc: {
    Server: class {
      getHealth = mockGetHealth;
    },
  },
}));
vi.mock("../lib/logger.js", () => ({
  getLogger: () => ({ warn: mockWarn, info: vi.fn(), error: vi.fn() }),
}));
vi.mock("../lib/lifecycle.js", () => ({ isAccepting: () => lifecycleState.accepting }));

import healthRouter from "./health.js";

const DB_ERROR =
  "connect ECONNREFUSED 10.0.12.5:5432 (postgres://zentrix:s3cr3t-pw@db.internal:5432/zentrixpay)";
const RPC_ERROR = "getaddrinfo ENOTFOUND rpc-internal.example (token=abc123)";

function app() {
  const a = express();
  a.use(healthRouter);
  return a;
}

describe("GET /health/ready — sanitized errors (#136)", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    mockGetHealth.mockReset();
    mockWarn.mockReset();
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ kinds: [] }), { status: 200 }));
  });

  it("reports ok with no error fields when dependencies are healthy", async () => {
    mockExecute.mockResolvedValue([]);
    mockGetHealth.mockResolvedValue({
      latestLedger: 10,
      oldestLedger: 1,
      ledgerRetentionWindow: 9,
    });

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.checks.database.error).toBeUndefined();
    expect(res.body.checks.sorobanRpc.error).toBeUndefined();
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("returns stable error codes instead of raw dependency messages", async () => {
    mockExecute.mockRejectedValue(new Error(DB_ERROR));
    mockGetHealth.mockRejectedValue(new Error(RPC_ERROR));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.status).toBe("error");
    expect(res.body.checks.database).toMatchObject({
      status: "error",
      error: "database_unavailable",
    });
    expect(res.body.checks.sorobanRpc).toMatchObject({
      status: "error",
      error: "soroban_rpc_unavailable",
    });
  });

  it("never exposes connection details in the response body", async () => {
    mockExecute.mockRejectedValue(new Error(DB_ERROR));
    mockGetHealth.mockRejectedValue(new Error(RPC_ERROR));

    const res = await request(app()).get("/health/ready");

    for (const leaked of [
      "s3cr3t-pw",
      "postgres://",
      "db.internal",
      "10.0.12.5",
      "5432",
      "ECONNREFUSED",
      "rpc-internal.example",
      "token=abc123",
      "ENOTFOUND",
    ]) {
      expect(res.text).not.toContain(leaked);
    }
  });

  it("keeps the raw error in server-side logs", async () => {
    const dbErr = new Error(DB_ERROR);
    mockExecute.mockRejectedValue(dbErr);
    mockGetHealth.mockResolvedValue({ latestLedger: 1, oldestLedger: 1, ledgerRetentionWindow: 0 });

    await request(app()).get("/health/ready");

    expect(mockWarn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "readiness_probe_failed",
        dependency: "database",
        code: "database_unavailable",
        err: dbErr,
      }),
      expect.any(String),
    );
  });

  it("sanitizes non-Error rejections too", async () => {
    mockExecute.mockRejectedValue("FATAL: password authentication failed for user zentrix");
    mockGetHealth.mockResolvedValue({ latestLedger: 1, oldestLedger: 1, ledgerRetentionWindow: 0 });

    const res = await request(app()).get("/health/ready");

    expect(res.body.checks.database.error).toBe("database_unavailable");
    expect(res.text).not.toContain("password authentication");
  });
});

describe("GET /health/ready — payment facilitator (#133)", () => {
  beforeEach(() => {
    mockExecute.mockReset().mockResolvedValue([]);
    mockGetHealth.mockReset().mockResolvedValue({
      latestLedger: 10,
      oldestLedger: 1,
      ledgerRetentionWindow: 9,
    });
    mockWarn.mockReset();
    mockFetch.mockReset();
  });

  it("is ready when the facilitator answers /supported", async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ kinds: [{ scheme: "exact" }, { scheme: "exact" }] }), {
        status: 200,
      }),
    );

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(200);
    expect(res.body.checks.facilitator).toMatchObject({
      status: "ok",
      required: true,
      details: { supportedKinds: 2 },
    });
    // Read-only: only GET /supported, never verify or settle.
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://facilitator.internal.example/x402/supported");
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
  });

  it("is not ready when the facilitator is unhealthy", async () => {
    mockFetch.mockResolvedValue(new Response("down", { status: 502 }));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.status).toBe("error");
    expect(res.body.checks.facilitator).toMatchObject({
      status: "error",
      error: "payment_facilitator_unavailable",
    });
    expect(res.body.checks.database.status).toBe("ok");
  });

  it("is not ready when the facilitator check times out", async () => {
    mockFetch.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          );
        }),
    );

    const started = Date.now();
    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks.facilitator).toMatchObject({
      status: "error",
      error: "payment_facilitator_timeout",
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("does not leak the facilitator URL in errors", async () => {
    mockFetch.mockRejectedValue(new Error("getaddrinfo ENOTFOUND facilitator.internal.example"));

    const res = await request(app()).get("/health/ready");

    expect(res.text).not.toContain("facilitator.internal.example");
  });

  it("keeps liveness independent of the facilitator", async () => {
    mockFetch.mockRejectedValue(new Error("down"));

    const res = await request(app()).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

// Issue #405: degraded dependencies, one at a time and together, and the
// HTTP status each combination must produce.
describe("GET /health/ready — degraded dependencies (#405)", () => {
  const healthyRpc = { latestLedger: 10, oldestLedger: 1, ledgerRetentionWindow: 9 };
  const healthyFacilitator = () =>
    new Response(JSON.stringify({ kinds: [{ scheme: "exact" }] }), { status: 200 });

  beforeEach(() => {
    mockExecute.mockReset().mockResolvedValue([]);
    mockGetHealth.mockReset().mockResolvedValue(healthyRpc);
    mockWarn.mockReset();
    mockFetch.mockReset().mockImplementation(async () => healthyFacilitator());
    mockConfig.READINESS_REQUIRE_FACILITATOR = true;
    lifecycleState.accepting = true;
  });

  it("returns 503 when only the database is down, and reports the others as ok", async () => {
    mockExecute.mockRejectedValue(new Error("connection refused"));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.status).toBe("error");
    expect(res.body.checks.database).toMatchObject({
      status: "error",
      error: "database_unavailable",
    });
    expect(res.body.checks.sorobanRpc.status).toBe("ok");
    expect(res.body.checks.facilitator.status).toBe("ok");
    expect(mockWarn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "readiness_probe_failed", dependency: "database" }),
      "readiness probe failed",
    );
  });

  it("returns 503 when only the Soroban RPC is down", async () => {
    mockGetHealth.mockRejectedValue(new Error("rpc down"));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks.sorobanRpc).toMatchObject({
      status: "error",
      error: "soroban_rpc_unavailable",
    });
    expect(res.body.checks.sorobanRpc.details).toBeUndefined();
    expect(res.body.checks.database.status).toBe("ok");
  });

  it("returns 503 with every failing check reported when all dependencies are down", async () => {
    mockExecute.mockRejectedValue(new Error("db down"));
    mockGetHealth.mockRejectedValue(new Error("rpc down"));
    mockFetch.mockRejectedValue(new Error("facilitator down"));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.status).toBe("error");
    expect(res.body.checks).toMatchObject({
      database: { status: "error", error: "database_unavailable" },
      sorobanRpc: { status: "error", error: "soroban_rpc_unavailable" },
      facilitator: { status: "error", error: "payment_facilitator_unavailable" },
    });
    expect(mockWarn).toHaveBeenCalledTimes(3);
  });

  it("returns 503 when the database and facilitator are down but the RPC is up", async () => {
    mockExecute.mockRejectedValue(new Error("db down"));
    mockFetch.mockResolvedValue(new Response("bad gateway", { status: 502 }));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks.database.status).toBe("error");
    expect(res.body.checks.facilitator.status).toBe("error");
    expect(res.body.checks.sorobanRpc.status).toBe("ok");
  });

  it("stays ready (200) when an optional facilitator is down", async () => {
    mockConfig.READINESS_REQUIRE_FACILITATOR = false;
    mockFetch.mockResolvedValue(new Response("down", { status: 503 }));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.checks.facilitator).toMatchObject({
      status: "error",
      required: false,
      error: "payment_facilitator_unavailable",
    });
  });

  it("still returns 503 for a database outage when the facilitator is optional", async () => {
    mockConfig.READINESS_REQUIRE_FACILITATOR = false;
    mockExecute.mockRejectedValue(new Error("db down"));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks.database.status).toBe("error");
  });

  it("treats a facilitator 200 with an unreadable body as healthy, without details", async () => {
    mockFetch.mockResolvedValue(new Response("not json", { status: 200 }));

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(200);
    expect(res.body.checks.facilitator.status).toBe("ok");
    expect(res.body.checks.facilitator.details).toBeUndefined();
  });

  it("returns 503 shutting_down without probing anything while draining", async () => {
    lifecycleState.accepting = false;

    const res = await request(app()).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.status).toBe("shutting_down");
    expect(res.body.checks).toBeUndefined();
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockGetHealth).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("keeps liveness at 200 while every dependency is down", async () => {
    mockExecute.mockRejectedValue(new Error("db down"));
    mockGetHealth.mockRejectedValue(new Error("rpc down"));
    mockFetch.mockRejectedValue(new Error("facilitator down"));

    const res = await request(app()).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockGetHealth).not.toHaveBeenCalled();
  });

  it("reports latency for every check, healthy or not", async () => {
    mockExecute.mockRejectedValue(new Error("db down"));

    const res = await request(app()).get("/health/ready");

    for (const name of ["database", "sorobanRpc", "facilitator"]) {
      expect(typeof res.body.checks[name].latencyMs).toBe("number");
      expect(res.body.checks[name].latencyMs).toBeGreaterThanOrEqual(0);
    }
  });
});

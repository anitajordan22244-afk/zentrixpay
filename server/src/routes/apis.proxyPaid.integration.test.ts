import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";

// Issue #414: the paid proxy path end to end against a real (local) upstream
// HTTP server. The x402 facilitator is replaced by a stub paywall that
// behaves like the real middleware at the edges this test cares about:
//   - no payment header      -> 402 + PAYMENT-REQUIRED, handler never runs
//   - payment header present -> handler runs; the PAYMENT-RESPONSE settlement
//                               header is only added when the final status
//                               is < 400 (the real middleware settles only then)

const { state, logs } = vi.hoisted(() => ({
  state: { api: null as any, recorded: [] as any[], paywallCalls: 0 },
  logs: [] as { fields: Record<string, unknown>; msg: string }[],
}));

const SETTLEMENT = {
  success: true,
  transaction: "tx-414",
  network: "stellar:testnet",
  payer: "G".padEnd(56, "P"),
};

vi.mock("../config.js", () => ({
  config: {
    BASE_URL: "http://gateway.test",
    NETWORK: "stellar:testnet",
    UPSTREAM_SECRET_KEY: "11".repeat(32),
    PROXY_MAX_REQUEST_BODY: "1mb",
    PROXY_MAX_RESPONSE_BYTES: 64 * 1024,
    PROXY_DEFAULT_TIMEOUT_MS: 500,
    PROXY_MAX_TIMEOUT_MS: 1000,
    PROXY_ALLOW_PRIVATE_UPSTREAMS: true,
  },
  upstreamKeyRing: [{ id: "default", hex: "11".repeat(32) }],
}));
vi.mock("../db/client.js", () => ({ db: {} }));
vi.mock("../middleware/rateLimiters.js", () => ({
  publishIpRateLimit: (_q: unknown, _s: unknown, n: () => void) => n(),
  publishWalletRateLimit: (_q: unknown, _s: unknown, n: () => void) => n(),
}));
vi.mock("../lib/logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/logger.js")>();
  const record = (fields: Record<string, unknown>, msg: string) => logs.push({ fields, msg });
  return { ...actual, getLogger: () => ({ info: record, warn: record, error: record }) };
});
vi.mock("../middleware/apiPaywall.js", async () => {
  const actual = await vi.importActual<typeof import("../middleware/apiPaywall.js")>(
    "../middleware/apiPaywall.js",
  );
  return {
    ...actual,
    apiPaywall: (req: express.Request, res: express.Response, next: express.NextFunction) => {
      state.paywallCalls += 1;
      const paid = req.headers["payment-signature"] ?? req.headers["x-payment"];
      if (!paid) {
        res.setHeader(
          "PAYMENT-REQUIRED",
          Buffer.from(JSON.stringify({ x402Version: 2, accepts: [] })).toString("base64"),
        );
        res.status(402).json({ error: "Payment required" });
        return;
      }
      const writeHead = res.writeHead;
      res.writeHead = function (this: express.Response, statusCode: number, ...rest: any[]) {
        if (statusCode < 400) {
          this.setHeader(
            "PAYMENT-RESPONSE",
            Buffer.from(JSON.stringify(SETTLEMENT)).toString("base64"),
          );
        }
        return (writeHead as any).call(this, statusCode, ...rest);
      } as typeof res.writeHead;
      next();
    },
    loadProxiedApi: (req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (state.api?.id !== req.params.id) return res.status(404).json({ error: "API not found" });
      res.locals.api = state.api;
      return next();
    },
  };
});
vi.mock("../services/apiService.js", () => ({
  ApiServiceError: class ApiServiceError extends Error {},
  getApiById: async (id: string) => (state.api?.id === id ? state.api : null),
  recordApiCall: async (call: unknown) => {
    state.recorded.push(call);
  },
  archiveApi: vi.fn(),
  createApi: vi.fn(),
  createApiPass: vi.fn(),
  effectiveMaxResponseBytes: () => 64 * 1024,
  getActivePass: vi.fn(),
  getApiStats: vi.fn(),
  getApiTimeSeries: vi.fn(),
  getOwnedApi: vi.fn(),
  listPublicApis: vi.fn(),
  listPayerCalls: vi.fn(),
  listPublisherApis: vi.fn(),
  listRecentCalls: vi.fn(),
  toOwnerApi: vi.fn(),
  toPublicApi: vi.fn(),
  toPublicOpenApi: vi.fn(),
  updateApi: vi.fn(),
  verifyOwnership: vi.fn(),
}));

import router from "./apis.js";
import { encryptSecret } from "../utils/secretBox.js";

type Seen = { method?: string; url?: string; headers?: http.IncomingHttpHeaders; body?: Buffer };

const PAID = { "payment-signature": Buffer.from('{"payload":"signed"}').toString("base64") };

function decodeHeader(value: string | undefined): any {
  return value ? JSON.parse(Buffer.from(value, "base64").toString("utf8")) : undefined;
}

function outcomeLog() {
  return logs.filter((l) => l.fields.event === "payment_settlement_outcome").at(-1)?.fields;
}

/** Waits for the response "finish" listener that records the call. */
async function recordedAfter(before: number) {
  for (let i = 0; i < 50 && state.recorded.length === before; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  return state.recorded.at(-1);
}

describe("paid proxy path with a mocked upstream (#414)", () => {
  let upstream: http.Server;
  let seen: Seen[];
  const app = express();
  app.disable("x-powered-by");
  app.use(router);

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        seen.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks),
        });
        if (req.url?.startsWith("/v1/missing")) {
          res.writeHead(404, { "content-type": "application/json" });
          return res.end(JSON.stringify({ error: "no such item" }));
        }
        if (req.url?.startsWith("/v1/broken")) return res.writeHead(503).end("maintenance");
        if (req.url?.startsWith("/v1/slow")) return setTimeout(() => res.end("late"), 2_000);
        if (req.url?.startsWith("/v1/echo")) {
          res.writeHead(201, {
            "content-type": req.headers["content-type"] ?? "application/octet-stream",
          });
          return res.end(Buffer.concat(chunks));
        }
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "max-age=60",
          "x-provider-trace": "trace-1",
          // An upstream must not be able to forge the gateway's payment headers.
          "payment-response": "forged",
          "set-cookie": "provider_session=1",
        });
        res.end(JSON.stringify({ weather: "sunny", path: req.url }));
      });
    });
    await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", () => r()));
    const { port } = upstream.address() as AddressInfo;
    state.api = {
      id: "api414",
      listed: true,
      price: "0.01",
      walletAddress: "G".padEnd(56, "A"),
      allowedMethods: ["GET", "POST"],
      upstreamUrl: `http://127.0.0.1:${port}/v1`,
      upstreamHeaderName: "x-provider-key",
      upstreamHeaderValueEnc: encryptSecret("provider-secret-414", "11".repeat(32)),
      timeoutMs: null,
    };
  });

  afterAll(() => new Promise<void>((r) => upstream.close(() => r())));

  beforeEach(() => {
    seen = [];
    logs.length = 0;
    state.paywallCalls = 0;
  });

  it("challenges an unpaid call with 402 and never contacts the upstream", async () => {
    const before = state.recorded.length;
    const res = await request(app).get("/api/api414/forecast");

    expect(res.status).toBe(402);
    expect(decodeHeader(res.headers["payment-required"])).toMatchObject({ x402Version: 2 });
    expect(seen).toHaveLength(0);
    expect(state.recorded.length).toBe(before);
  });

  it("forwards a paid call and returns the upstream response with the settlement receipt", async () => {
    const before = state.recorded.length;
    const res = await request(app)
      .get("/api/api414/forecast/today?city=Lagos&units=metric")
      .set(PAID)
      .set("accept", "application/json")
      .set("x-client-tag", "agent-7")
      .set("cookie", "gateway_session=1")
      .set("x-forwarded-for", "203.0.113.9");

    // Response: upstream status, body and safe headers pass through.
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      weather: "sunny",
      path: "/v1/forecast/today?city=Lagos&units=metric",
    });
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("max-age=60");
    expect(res.headers["x-provider-trace"]).toBe("trace-1");
    expect(res.headers["set-cookie"]).toBeUndefined();
    // The settlement receipt is the gateway's, not the upstream's forged one.
    expect(decodeHeader(res.headers["payment-response"])).toEqual(SETTLEMENT);

    // Forwarding: one upstream call, mapped path and query, secret injected,
    // payment/cookie/forwarding headers removed, caller headers kept.
    expect(seen).toHaveLength(1);
    const call = seen[0];
    expect(call.method).toBe("GET");
    expect(call.url).toBe("/v1/forecast/today?city=Lagos&units=metric");
    expect(call.headers?.["x-provider-key"]).toBe("provider-secret-414");
    expect(call.headers?.["x-client-tag"]).toBe("agent-7");
    expect(call.headers?.accept).toBe("application/json");
    expect(call.headers?.["payment-signature"]).toBeUndefined();
    expect(call.headers?.cookie).toBeUndefined();
    expect(call.headers?.["x-forwarded-for"]).toBeUndefined();

    // Recording: one charged call with the settlement transaction.
    const recorded = await recordedAfter(before);
    expect(state.recorded.length).toBe(before + 1);
    expect(recorded).toMatchObject({
      apiId: "api414",
      charged: true,
      method: "GET",
      responseStatus: 200,
      txHash: "tx-414",
      payerAddress: SETTLEMENT.payer,
    });
    expect(outcomeLog()).toMatchObject({
      outcome: "charged",
      apiId: "api414",
      paidVia: "x402",
      responseStatus: 200,
      transaction: "tx-414",
      network: "stellar:testnet",
    });
  });

  it("forwards a paid POST body byte for byte", async () => {
    const body = Buffer.from([0, 1, 2, 250, 255, 10, 13]);
    const res = await request(app)
      .post("/api/api414/echo")
      .set(PAID)
      .set("content-type", "application/octet-stream")
      .send(body);

    expect(res.status).toBe(201);
    expect(Buffer.compare(seen[0].body!, body)).toBe(0);
    expect(seen[0].headers?.["content-length"]).toBe(String(body.length));
    expect(Buffer.from(res.body as Buffer).equals(body)).toBe(true);
  });

  it.each([
    ["404", "/api/api414/missing/1", 404],
    ["503", "/api/api414/broken", 503],
  ])("passes an upstream %s through without charging", async (_label, path, status) => {
    const before = state.recorded.length;
    const res = await request(app).get(path).set(PAID);

    expect(res.status).toBe(status);
    expect(res.headers["payment-response"]).toBeUndefined();
    expect(seen).toHaveLength(1);
    const recorded = await recordedAfter(before);
    expect(recorded).toMatchObject({ charged: false, responseStatus: status, txHash: null });
    expect(outcomeLog()).toMatchObject({ outcome: "not_charged", responseStatus: status });
    expect(outcomeLog()?.transaction).toBeUndefined();
  });

  it("returns 504 without charging when the upstream times out", async () => {
    const before = state.recorded.length;
    const res = await request(app).get("/api/api414/slow").set(PAID);

    expect(res.status).toBe(504);
    expect(res.body).toMatchObject({ error: "upstream_failed", reason: "timeout" });
    expect(res.headers["payment-response"]).toBeUndefined();
    expect(await recordedAfter(before)).toMatchObject({ charged: false, responseStatus: 504 });
  });

  it("returns 502 without charging when the upstream cannot be reached", async () => {
    const original = state.api.upstreamUrl;
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", () => r()));
    const { port } = closed.address() as AddressInfo;
    await new Promise<void>((r) => closed.close(() => r()));
    state.api.upstreamUrl = `http://127.0.0.1:${port}/v1`;
    try {
      const before = state.recorded.length;
      const res = await request(app).get("/api/api414/forecast").set(PAID);

      expect(res.status).toBe(502);
      expect(res.body).toMatchObject({ error: "upstream_failed", reason: "network" });
      expect(res.headers["payment-response"]).toBeUndefined();
      expect(await recordedAfter(before)).toMatchObject({ charged: false, responseStatus: 502 });
    } finally {
      state.api.upstreamUrl = original;
    }
  });
});

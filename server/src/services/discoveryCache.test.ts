import { beforeEach, describe, expect, it } from "vitest";
// The .js suffix is deliberate: the server is Node ESM, and this import keeps
// the module-loading path the built server uses under test (#456).
import {
  getDiscoveryCache,
  invalidateDiscoveryCache,
  setDiscoveryCache,
  setDiscoveryCacheTtl,
} from "./discoveryCache.js";
import type { ApiRow } from "../db/schema.js";

function apiRow(id: string): ApiRow {
  return {
    id,
    publisherId: "pub_1",
    name: `API ${id}`,
    description: null,
    upstreamUrl: "https://up.test",
    price: "0.01",
    priceRules: [],
    scheduledPrice: null,
    effectiveAt: null,
    walletAddress: "GWALLET",
    allowedMethods: ["GET"],
    payerAllowlist: null,
    payerDenylist: [],
    upstreamHeaderName: null,
    upstreamHeaderValueEnc: null,
    upstreamQueryName: null,
    upstreamQueryValueEnc: null,
    openapiSpec: null,
    timeoutMs: null,
    maxResponseBytes: null,
    webhookUrl: null,
    webhookSecretEnc: null,
    webhookPreviousSecretEnc: null,
    webhookPreviousSecretExpiresAt: null,
    healthPath: null,
    healthy: true,
    healthFailures: 0,
    lastHealthCheckAt: null,
    ownershipToken: "token",
    ownershipVerifiedAt: null,
    listed: true,
    tags: [],
    passPrice: null,
    passDurationMs: 3_600_000,
    freeCallsPerDay: 0,
    onchainStatus: "none",
    onchainTxHash: null,
    streamingEnabled: false,
    network: null,
    archivedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  } as ApiRow;
}

describe("discovery cache (#456)", () => {
  beforeEach(() => {
    setDiscoveryCacheTtl(60_000);
    invalidateDiscoveryCache();
  });

  it("loads as a Node ESM module with extensioned relative imports", () => {
    expect(getDiscoveryCache()).toBeNull();
  });

  it("returns the cached rows until the TTL expires", () => {
    const rows = [apiRow("api_cuid_1"), apiRow("api_cuid_2")];
    setDiscoveryCache(rows);
    expect(getDiscoveryCache()).toEqual(rows);
  });

  it("expires entries once the TTL elapses", () => {
    setDiscoveryCacheTtl(0);
    setDiscoveryCache([apiRow("api_cuid_3")]);
    expect(getDiscoveryCache()).toBeNull();
  });

  it("drops the cached rows when invalidated", () => {
    setDiscoveryCache([apiRow("api_cuid_4")]);
    invalidateDiscoveryCache();
    expect(getDiscoveryCache()).toBeNull();
  });
});

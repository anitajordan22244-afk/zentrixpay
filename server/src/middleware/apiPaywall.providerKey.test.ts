import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../db/client.js", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) }),
  },
}));

vi.mock("../lib/payerAccessProof.js", () => ({
  verifiedPayerFromRequest: () => ({ ok: false, reason: "missing" }),
}));

import { checkPayerAccess } from "./apiPaywall.js";
import type { Request, Response, NextFunction } from "express";

describe("apiPaywall – x-provider-key header never skips payment", () => {
  it("does not set creditPayer, passId, or freeCall=true when x-provider-key is present", async () => {
    const api = {
      id: "test-api-id",
      healthy: true,
      listed: true,
      price: "0.01",
      priceRules: [],
      freeCallsPerDay: 0,
      payerDenylist: [],
      payerAllowlist: null,
    };

    const req = {
      headers: { "x-provider-key": "supersecret" },
      params: {},
    } as unknown as Request;

    const res = {
      locals: { api },
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as Response;

    const next = vi.fn() as unknown as NextFunction;

    await checkPayerAccess(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(res.locals.creditPayer).toBeUndefined();
    expect(res.locals.passId).toBeUndefined();
    expect(res.locals.freeCall).toBeFalsy();
  });
});

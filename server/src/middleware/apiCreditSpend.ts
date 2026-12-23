// Issue #469: spending limits are stored in Postgres (callerSpendCaps, callerDailySpend)
// and survive restarts; callers set their own cap via the signed credit spend headers.
import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";
import {
  apiCreditRequestBodyHash,
  verifyApiCreditSpendSignature,
} from "../lib/apiCreditSignature.js";
import { resolveApiPrice } from "./apiPaywall.js";
import type { ApiRow } from "../db/schema.js";
import { ApiCreditError, spendApiCredit } from "../services/apiCredits.js";
import { db } from "../db/client.js";
import { callerSpendCaps, callerDailySpend } from "../db/schema.js";
import { and, eq, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { usdcToStroops } from "../utils/usdc.js";

const CREDIT_HEADERS = [
  "x-credit-wallet",
  "x-credit-timestamp",
  "x-credit-nonce",
  "x-credit-signature",
] as const;

/** Default daily spend limit (USDC) when no per-wallet cap is configured. */
const DEFAULT_DAILY_CAP_USDC = "1000";

/**
 * Look up the per-wallet cap for this API, falling back to the default.
 * Returns the cap as a USDC string.
 */
async function getDailyCap(apiId: string, walletAddress: string): Promise<string> {
  const [row] = await db
    .select({ dailyCapUsdc: callerSpendCaps.dailyCapUsdc })
    .from(callerSpendCaps)
    .where(and(eq(callerSpendCaps.apiId, apiId), eq(callerSpendCaps.walletAddress, walletAddress)))
    .limit(1);
  return row?.dailyCapUsdc ?? DEFAULT_DAILY_CAP_USDC;
}

/**
 * Returns the amount already spent today (UTC) by this wallet for this API.
 * Returns "0" if no record exists.
 */
async function getTodaySpend(apiId: string, walletAddress: string): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  const [row] = await db
    .select({ totalUsdc: callerDailySpend.totalUsdc })
    .from(callerDailySpend)
    .where(
      and(
        eq(callerDailySpend.apiId, apiId),
        eq(callerDailySpend.walletAddress, walletAddress),
        eq(callerDailySpend.date, today),
      ),
    )
    .limit(1);
  return row?.totalUsdc ?? "0";
}

/**
 * Add `amount` (USDC string) to this wallet's daily spend total for this API,
 * upserting the row for today.
 */
async function addTodaySpend(apiId: string, walletAddress: string, amount: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  await db
    .insert(callerDailySpend)
    .values({
      id: createId(),
      apiId,
      walletAddress,
      date: today,
      totalUsdc: amount,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [callerDailySpend.apiId, callerDailySpend.walletAddress, callerDailySpend.date],
      set: {
        totalUsdc: sql`(${callerDailySpend.totalUsdc}::numeric + ${amount}::numeric)::text`,
        updatedAt: new Date(),
      },
    });
}

export async function spendSignedApiCredit(req: Request, res: Response, next: NextFunction) {
  const present = CREDIT_HEADERS.some((name) => req.headers[name] !== undefined);
  if (!present) return next();

  const values = CREDIT_HEADERS.map((name) => req.headers[name]);
  if (values.some((value) => typeof value !== "string")) {
    return res.status(401).json({ error: "All X-Credit-* headers are required" });
  }
  const [walletAddress, timestamp, nonce, signature] = values as string[];
  const api = res.locals.api as ApiRow | undefined;
  if (!api) return res.status(500).json({ error: "Credit spending requires a loaded API" });

  const result = verifyApiCreditSpendSignature({
    walletAddress,
    apiId: api.id,
    method: req.method,
    path: req.originalUrl,
    timestamp,
    nonce,
    bodyHash: apiCreditRequestBodyHash(Buffer.isBuffer(req.body) ? req.body : undefined),
    signature,
    nowMs: Date.now(),
    maxSkewMs: config.SIGNATURE_MAX_SKEW_MS,
  });
  if (!result.ok) {
    return res.status(401).json({ error: `Invalid credit signature: ${result.error}` });
  }

  if (api.payerDenylist?.includes(walletAddress)) {
    return res.status(403).json({ error: "This wallet is not allowed to call this API" });
  }
  if (api.payerAllowlist?.length && !api.payerAllowlist.includes(walletAddress)) {
    return res.status(403).json({ error: "This API is restricted to approved wallets" });
  }

  // Enforce daily spend limit per wallet per API (DB-backed, survives restarts)
  const price = resolveApiPrice(
    api,
    req.method,
    Array.isArray(req.params.path)
      ? (req.params.path as string[]).length
        ? `/${(req.params.path as string[]).join("/")}`
        : "/"
      : "/",
  );

  const [cap, spent] = await Promise.all([
    getDailyCap(api.id, walletAddress),
    getTodaySpend(api.id, walletAddress),
  ]);

  const capStroops = usdcToStroops(cap);
  const spentStroops = usdcToStroops(spent);
  const priceStroops = usdcToStroops(price);

  if (spentStroops + priceStroops > capStroops) {
    return res.status(403).json({ error: "Daily spend limit reached for this wallet and API" });
  }

  try {
    const balance = await spendApiCredit({ apiId: api.id, walletAddress, nonce });
    // Record the spend in DB after successful credit deduction
    await addTodaySpend(api.id, walletAddress, price);

    res.locals.creditPayer = walletAddress;
    res.locals.apiCreditBalance = balance;
    res.locals.apiCallPrice = resolveApiPrice(
      api,
      req.method,
      Array.isArray(req.params.path)
        ? (req.params.path as string[]).length
          ? `/${(req.params.path as string[]).join("/")}`
          : "/"
        : typeof req.params.path === "string" && req.params.path
          ? `/${req.params.path}`
          : "/",
    );
    return next();
  } catch (err) {
    if (err instanceof ApiCreditError) {
      return res.status(err.status).json({ error: err.message });
    }
    return next(err);
  }
}

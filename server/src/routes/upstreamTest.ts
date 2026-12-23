import { Router, type RequestHandler } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { apis } from "../db/schema.js";
import { apiKeyAuth } from "../middleware/apiKeyAuth.js";
import { requestSignatureAuth } from "../middleware/requestSignatureAuth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { getRateLimitStore } from "../lib/rateLimit/index.js";
import { logger } from "../lib/logger.js";
import { testUpstreamConfig } from "../services/upstreamConfigTest.js";

const router = Router();

/** Tests per publisher per minute: enough to iterate on a config, not enough to use as a free proxy. */
export const UPSTREAM_TEST_RATE_LIMIT_MAX = 10;
const UPSTREAM_TEST_RATE_LIMIT_WINDOW_MS = 60_000;

const upstreamTestRateLimit = createRateLimiter({
  store: getRateLimitStore(),
  max: UPSTREAM_TEST_RATE_LIMIT_MAX,
  windowMs: UPSTREAM_TEST_RATE_LIMIT_WINDOW_MS,
  limiterName: "upstream_test_publisher",
  keyGenerator: (req) => `upstream-test:publisher:${req.publisher?.id ?? "anonymous"}`,
});

// API ids are text (migration 0024_api_id_text_types): a request path is only
// a candidate id when it could be one, so malformed ids never reach the query.
const API_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

// Express 5 types route params as `string | string[]`; one path segment is a
// single value, so narrow it before treating it as an id.
function routeParam(req: { params: Record<string, string | string[]> }, key: string): string {
  const value = req.params[key];
  return Array.isArray(value) ? (value[0] ?? "") : value;
}

async function loadOwnedApi(id: string, publisherId: string) {
  if (!API_ID_PATTERN.test(id)) return null;
  const [row] = await db
    .select()
    .from(apis)
    .where(and(eq(apis.id, id), eq(apis.publisherId, publisherId), isNull(apis.archivedAt)))
    .limit(1);
  return row ?? null;
}

// POST /apis/:id/test-upstream — one unpaid, bounded request to the saved
// upstream configuration; returns status and latency only (owner, #142).
const testUpstreamHandler: RequestHandler = async (req, res) => {
  const api = await loadOwnedApi(routeParam(req, "id"), req.publisher!.id);
  if (!api) {
    res.status(404).json({ error: "API not found" });
    return;
  }
  const result = await testUpstreamConfig(api);
  logger.info(
    {
      event: "api_upstream_test",
      apiId: api.id,
      ok: result.ok,
      status: result.status,
      latencyMs: result.latencyMs,
      errorKind: result.error?.kind,
    },
    "provider upstream configuration test",
  );
  res.setHeader("Cache-Control", "no-store");
  res.json({ apiId: api.id, ...result });
};

router.post(
  "/apis/:id/test-upstream",
  apiKeyAuth,
  requestSignatureAuth,
  upstreamTestRateLimit,
  testUpstreamHandler,
);

export default router;

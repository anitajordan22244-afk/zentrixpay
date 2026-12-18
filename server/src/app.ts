import express, { type Express } from "express";
import compression from "compression";
import { config } from "./config.js";
import { corsMiddleware } from "./cors.js";
import { securityHeaders } from "./middleware/security.js";
import { requestContextMiddleware } from "./middleware/requestContext.js";
import { inFlightMiddleware } from "./middleware/inFlight.js";
import { requestTimeout } from "./middleware/timeout.js";
import { requestDurationMiddleware } from "./middleware/requestDuration.js";
import { globalErrorHandler } from "./middleware/errorHandler.js";
import healthRouter from "./routes/health.js";
import publisherRouter from "./routes/publishers.js";
import apisRouter from "./routes/apis.js";
import upstreamTestRouter from "./routes/upstreamTest.js";
import webhooksRouter from "./routes/webhooks.js";
import discoveryRouter from "./routes/discovery.js";
import docsRouter from "./routes/docs.js";
import metricsRouter from "./routes/metrics.js";

export function createApp(): Express {
  const app = express();

  app.use(securityHeaders());
  app.use(compression());
  app.use(corsMiddleware());
  app.use(requestContextMiddleware);
  app.use(inFlightMiddleware);
  // The pay-per-call proxy forwards request bodies byte-for-byte, so it reads
  // them raw itself (routes/apis.ts) instead of going through the JSON parser.
  const jsonParser = express.json({ limit: config.MAX_JSON_BODY_SIZE });
  app.use((req, res, next) => (req.path.startsWith("/api/") ? next() : jsonParser(req, res, next)));
  app.use(requestTimeout(config.REQUEST_TIMEOUT_MS));
  app.use(requestDurationMiddleware);

  // Routes
  app.use(healthRouter);
  app.use(publisherRouter);
  app.use(upstreamTestRouter);
  app.use(webhooksRouter);
  app.use(apisRouter);
  app.use(discoveryRouter);
  app.use(metricsRouter);

  // OpenAPI spec + Swagger UI (all envs; UI is CDN-based, no extra package needed)
  app.use(docsRouter);

  // Global error handler: logs and returns the request's requestId (#406).
  app.use(globalErrorHandler);

  return app;
}

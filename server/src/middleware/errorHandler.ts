import type { NextFunction, Request, Response } from "express";
import { getLogger, getRequestId } from "../lib/logger.js";
import { captureServerException } from "../lib/sentry.js";

/**
 * Returns the current request's ID (#406).
 *
 * Prefers the value `requestContextMiddleware` stored on `res.locals`, so the
 * ID is still known when an error reaches Express outside the request's async
 * context (for example from a callback registered before the context
 * existed); falls back to the async-context value.
 */
export function requestIdFor(res: Response): string | undefined {
  const fromLocals = res.locals?.requestId;
  return typeof fromLocals === "string" && fromLocals.length > 0 ? fromLocals : getRequestId();
}

/**
 * Global Express error handler (#406).
 *
 * Every unhandled error is logged with the request's `requestId`, method and
 * path, so the log line can be matched with the `x-request-id` response
 * header, the `http_request` access log and the trace. The 500 body echoes
 * the same `requestId` so a client can quote it in a support request; it
 * never contains the error message.
 */
export function globalErrorHandler(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const requestId = requestIdFor(res);
  getLogger().error(
    {
      err,
      event: "unhandled_error",
      ...(requestId ? { requestId } : {}),
      method: req.method,
      path: req.originalUrl || req.url,
    },
    "unhandled error",
  );
  captureServerException(err);

  // Headers are already out (e.g. a streamed proxy response failed midway):
  // let Express close the connection instead of writing a second response.
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(500).json({
    error: "Internal server error",
    ...(requestId ? { requestId } : {}),
  });
}

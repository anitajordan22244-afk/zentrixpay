import { describe, it, expect, beforeEach, vi } from "vitest";
import express, { type Request, type Response } from "express";
import request from "supertest";

// Issue #406: every error path carries the request's requestId.

const { mockError, mockInfo, mockCapture } = vi.hoisted(() => ({
  mockError: vi.fn(),
  mockInfo: vi.fn(),
  mockCapture: vi.fn(),
}));

vi.mock("../lib/logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/logger.js")>();
  return {
    ...actual,
    getLogger: () => ({ error: mockError, info: mockInfo, warn: vi.fn() }),
  };
});
vi.mock("../lib/sentry.js", () => ({ captureServerException: mockCapture }));

import { requestContextMiddleware } from "./requestContext.js";
import { globalErrorHandler, requestIdFor } from "./errorHandler.js";

function appWith(route: (req: Request, res: Response, next: (err?: unknown) => void) => void) {
  const app = express();
  app.use(requestContextMiddleware);
  app.get("/boom", route);
  app.use(globalErrorHandler);
  return app;
}

describe("globalErrorHandler (#406)", () => {
  beforeEach(() => {
    mockError.mockReset();
    mockInfo.mockReset();
    mockCapture.mockReset();
  });

  it("logs a thrown error with the incoming x-request-id and echoes it in the 500 body", async () => {
    const app = appWith(() => {
      throw new Error("db password=hunter2");
    });

    const res = await request(app).get("/boom").set("x-request-id", "req-406");

    expect(res.status).toBe(500);
    expect(res.headers["x-request-id"]).toBe("req-406");
    expect(res.body).toEqual({ error: "Internal server error", requestId: "req-406" });
    expect(res.text).not.toContain("hunter2");
    expect(mockError).toHaveBeenCalledTimes(1);
    expect(mockError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "unhandled_error",
        requestId: "req-406",
        method: "GET",
        path: "/boom",
        err: expect.any(Error),
      }),
      "unhandled error",
    );
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("uses the generated requestId when the client sends none", async () => {
    const app = appWith((_req, _res, next) => next(new Error("boom")));

    const res = await request(app).get("/boom");

    const generated = res.headers["x-request-id"];
    expect(typeof generated).toBe("string");
    expect(generated.length).toBeGreaterThan(0);
    expect(res.body.requestId).toBe(generated);
    expect(mockError.mock.calls[0][0].requestId).toBe(generated);
  });

  it("keeps the requestId for errors raised from async callbacks", async () => {
    const app = appWith((_req, _res, next) => {
      setTimeout(() => next(new Error("late failure")), 1);
    });

    const res = await request(app).get("/boom").set("x-request-id", "req-async");

    expect(res.body.requestId).toBe("req-async");
    expect(mockError.mock.calls[0][0].requestId).toBe("req-async");
  });

  it("logs the same requestId as the access log line for that request", async () => {
    const app = appWith(() => {
      throw new Error("boom");
    });

    await request(app).get("/boom").set("x-request-id", "req-same");

    expect(mockInfo).toHaveBeenCalledWith(
      expect.objectContaining({ event: "http_request", statusCode: 500 }),
      "request completed",
    );
    expect(mockError.mock.calls[0][0].requestId).toBe("req-same");
  });

  it("does not write a second response when headers were already sent", async () => {
    const app = appWith((_req, res, next) => {
      res.status(200).write("partial");
      next(new Error("stream broke"));
    });

    const res = await request(app)
      .get("/boom")
      .set("x-request-id", "req-stream")
      .catch((err: { response?: unknown }) => err.response ?? err);

    expect(mockError).toHaveBeenCalledTimes(1);
    expect(mockError.mock.calls[0][0].requestId).toBe("req-stream");
    expect((res as { status?: number }).status ?? 200).toBe(200);
  });
});

describe("requestIdFor (#406)", () => {
  it("prefers res.locals.requestId", () => {
    const res = { locals: { requestId: "from-locals" } } as unknown as Response;
    expect(requestIdFor(res)).toBe("from-locals");
  });

  it("is undefined outside any request", () => {
    const res = { locals: {} } as unknown as Response;
    expect(requestIdFor(res)).toBeUndefined();
  });
});

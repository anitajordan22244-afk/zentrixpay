import { afterEach, describe, expect, it, vi } from "vitest";
import { endpointsFromSpec, fetchOpenApiSpec, type OpenApiSpec } from "./apis.js";

describe("endpointsFromSpec (#182)", () => {
  it("returns no endpoints for a missing or path-less document", () => {
    expect(endpointsFromSpec(null)).toEqual([]);
    expect(endpointsFromSpec(undefined)).toEqual([]);
    expect(endpointsFromSpec({ openapi: "3.0.0" })).toEqual([]);
    expect(endpointsFromSpec({ openapi: "3.0.0", paths: {} })).toEqual([]);
  });

  it("lists method, path and summary for each operation", () => {
    const spec: OpenApiSpec = {
      openapi: "3.0.0",
      paths: {
        "/weather": {
          get: { summary: "Current weather" },
          post: { description: "Submit a reading", requestBody: { content: {} } },
        },
        "/forecast/{city}": {
          get: { summary: "  Forecast  " },
        },
      },
    };

    expect(endpointsFromSpec(spec)).toEqual([
      {
        method: "GET",
        path: "/weather",
        summary: "Current weather",
        parameters: [],
        hasRequestBody: false,
      },
      {
        method: "POST",
        path: "/weather",
        summary: "Submit a reading",
        parameters: [],
        hasRequestBody: true,
      },
      {
        method: "GET",
        path: "/forecast/{city}",
        summary: "Forecast",
        parameters: [],
        hasRequestBody: false,
      },
    ]);
  });

  it("orders methods within a path by HTTP_METHODS and ignores unsupported ones", () => {
    const spec: OpenApiSpec = {
      paths: {
        "/items": {
          delete: {},
          options: { summary: "ignored" },
          head: {},
          trace: {},
          get: {},
          patch: {},
          put: {},
          summary: "not an operation",
        },
      },
    };

    expect(endpointsFromSpec(spec).map((e) => e.method)).toEqual(["GET", "PUT", "PATCH", "DELETE"]);
  });

  it("sets summary to null when the operation has none", () => {
    const [endpoint] = endpointsFromSpec({ paths: { "/x": { get: {} } } });
    expect(endpoint.summary).toBeNull();
  });

  it("merges path-level parameters and lets operation parameters override them", () => {
    const spec: OpenApiSpec = {
      paths: {
        "/forecast/{city}": {
          parameters: [
            { name: "city", in: "path", description: "City name" },
            { name: "units", in: "query", description: "shared" },
          ],
          get: {
            parameters: [
              { name: "units", in: "query", required: true, description: "metric or imperial" },
              { name: "days", in: "query" },
            ],
          },
        },
      },
    };

    expect(endpointsFromSpec(spec)[0].parameters).toEqual([
      { name: "city", in: "path", required: true, description: "City name" },
      { name: "units", in: "query", required: true, description: "metric or imperial" },
      { name: "days", in: "query", required: false, description: null },
    ]);
  });

  it("resolves local $ref parameters and request bodies", () => {
    const spec: OpenApiSpec = {
      paths: {
        "/items": {
          post: {
            parameters: [{ $ref: "#/components/parameters/Trace" }, { $ref: "#/missing/ref" }],
            requestBody: { $ref: "#/components/requestBodies/Item" },
          },
        },
      },
      components: {
        parameters: { Trace: { name: "X-Trace", in: "header" } },
        requestBodies: { Item: { content: { "application/json": {} } } },
      },
    };

    const [endpoint] = endpointsFromSpec(spec);
    expect(endpoint.parameters).toEqual([
      { name: "X-Trace", in: "header", required: false, description: null },
    ]);
    expect(endpoint.hasRequestBody).toBe(true);
  });

  it("skips malformed path items, operations and parameters", () => {
    const spec = {
      paths: {
        "/bad": "not an object",
        "/list": [],
        "/ok": {
          get: "nope",
          post: {
            parameters: [null, "x", { name: "q" }, { in: "query" }, { name: "q", in: "query" }],
          },
        },
      },
    } as unknown as OpenApiSpec;

    expect(endpointsFromSpec(spec)).toEqual([
      {
        method: "POST",
        path: "/ok",
        summary: null,
        parameters: [{ name: "q", in: "query", required: false, description: null }],
        hasRequestBody: false,
      },
    ]);
  });
});

describe("fetchOpenApiSpec (#182)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requests GET /apis/:id/openapi.json for an id", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ openapi: "3.0.0", paths: {} }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const spec = await fetchOpenApiSpec("api 1");

    expect(spec).toEqual({ openapi: "3.0.0", paths: {} });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/apis\/api%201\/openapi\.json$/);
  });

  it("uses an absolute openapiUrl as-is", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchOpenApiSpec("https://gateway.example/apis/abc/openapi.json");

    expect(fetchMock.mock.calls[0][0]).toBe("https://gateway.example/apis/abc/openapi.json");
  });

  it("throws the server's error message on a non-2xx response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "No OpenAPI document for this API" }), {
          status: 404,
        }),
      ),
    );

    await expect(fetchOpenApiSpec("abc")).rejects.toThrow("No OpenAPI document for this API");
  });
});

describe("fetchOpenApiSpec — error paths (#390)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("passes the abort signal through to fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    await fetchOpenApiSpec("abc", controller.signal);

    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });

  it("falls back to a generic message when the error body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502 })),
    );

    await expect(fetchOpenApiSpec("abc")).rejects.toThrow("Request failed (HTTP 502)");
  });

  it("falls back to a generic message when the error JSON has no error field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false }), { status: 500 })),
    );

    await expect(fetchOpenApiSpec("abc")).rejects.toThrow("Request failed (HTTP 500)");
  });

  it("joins structured validation errors into one message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { id: { _errors: ["Invalid id"] } } }), {
          status: 400,
        }),
      ),
    );

    await expect(fetchOpenApiSpec("abc")).rejects.toThrow("id: Invalid id");
  });

  it("propagates network failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(fetchOpenApiSpec("abc")).rejects.toThrow("Failed to fetch");
  });

  it("returns null for a 2xx response whose body is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not json", { status: 200 })));

    await expect(fetchOpenApiSpec("abc")).resolves.toBeNull();
  });

  it("feeds a fetched spec straight into endpointsFromSpec", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ paths: { "/ping": { get: { summary: "Ping" } } } }), {
          status: 200,
        }),
      ),
    );

    const endpoints = endpointsFromSpec(await fetchOpenApiSpec("abc"));

    expect(endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(["GET /ping"]);
  });
});

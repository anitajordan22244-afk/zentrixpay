# Tracing the paid-call path (issue #218)

Each paid call produces one trace. The spans, in order:

| Span                      | Covers                                      | Attribute           |
| ------------------------- | ------------------------------------------- | ------------------- |
| `paywall.lookup`          | Loading the API row before the paywall runs | `zentrixpay.api.id` |
| `x402.facilitator.verify` | Facilitator verify call                     | `x402.network`      |
| `upstream.call`           | Upstream request (buffered path)            | `zentrixpay.api.id` |
| `x402.facilitator.settle` | Facilitator settle call                     | `x402.network`      |

Spans are only exported when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Without it,
tracing is a no-op.

## View traces locally with Jaeger

1. Start Jaeger (it is behind a compose profile, so it does not start by default):

   ```sh
   docker compose --profile tracing up -d jaeger
   ```

2. Run the server with the OTLP endpoint set:

   ```sh
   export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces
   export OTEL_SERVICE_NAME=zentrixpay-server   # optional
   pnpm --filter @zentrixpay/server dev
   ```

3. Make a paid call, then open http://localhost:16686, pick the
   `zentrixpay-server` service, and open the newest trace. Filter by the
   `zentrixpay.api.id` tag to find calls to one API.

## Correlating logs with `requestId`

Every HTTP request gets a request ID: the incoming `x-request-id` header if
the client sent one, otherwise a generated one. It is:

- returned on the response as `x-request-id`;
- added as `requestId` to every log line written while handling the request,
  including the `http_request` access log;
- added explicitly to the `unhandled_error` log written by the global error
  handler (`server/src/middleware/errorHandler.ts`), which also reads it from
  `res.locals.requestId` in case the error arrives outside the request's async
  context;
- returned in the body of a `500 Internal server error` response, as
  `{ "error": "Internal server error", "requestId": "..." }`, so a caller can
  quote it.

To find everything about one failed call, search the logs for its
`requestId`. When writing new error paths, log through `getLogger()` from
`server/src/lib/logger.ts` rather than `console`, so the ID is attached.

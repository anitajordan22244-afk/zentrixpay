import { z } from 'zod';

/**
 * Shape of an error body returned by the API.
 * The API may return:
 *  - a plain string message
 *  - an object with a `message` field
 *  - an object with an `error` field (string or nested object)
 *  - a zod-style error object: `{ errors: [{ message, path }] }` or `{ issues: [...] }`
 *  - an array of zod issues
 */
export type ApiErrorBody = unknown;

export interface NormalizedApiError {
  /** HTTP status code, if known. */
  status?: number;
  /** Machine-readable error code, if provided by the API. */
  code?: string;
  /** User-facing message. */
  message: string;
  /** Field-level errors keyed by field path, when available. */
  fieldErrors?: Record<string, string>;
  /** Original error/body for debugging. */
  raw?: unknown;
}

const DEFAULT_MESSAGE = 'Something went wrong. Please try again.';

const NETWORK_MESSAGE =
  'Unable to reach the server. Please check your connection and try again.';

const TIMEOUT_MESSAGE = 'The request timed out. Please try again.';

const STATUS_MESSAGES: Record<number, string> = {
  400: 'The request was invalid. Please check your input and try again.',
  401: 'You are not authorized. Please sign in and try again.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested resource was not found.',
  408: 'The request timed out. Please try again.',
  409: 'This action conflicts with the current state. Please refresh and try again.',
  413: 'The submitted data is too large.',
  422: 'Some of the provided information is invalid. Please review and try again.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'The server encountered an error. Please try again later.',
  502: 'The server is temporarily unavailable. Please try again later.',
  503: 'The service is temporarily unavailable. Please try again later.',
  504: 'The server took too long to respond. Please try again later.',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

interface ZodIssueLike {
  message?: unknown;
  path?: unknown;
  code?: unknown;
}

function extractZodIssues(body: unknown): ZodIssueLike[] | undefined {
  if (Array.isArray(body)) {
    return body.filter(isRecord) as ZodIssueLike[];
  }
  if (isRecord(body)) {
    if (Array.isArray(body.issues)) {
      return body.issues.filter(isRecord) as ZodIssueLike[];
    }
    if (Array.isArray(body.errors)) {
      return body.errors.filter(isRecord) as ZodIssueLike[];
    }
  }
  return undefined;
}

function formatIssuePath(path: unknown): string | undefined {
  if (Array.isArray(path)) {
    const parts = path
      .map((p) => (typeof p === 'string' || typeof p === 'number' ? String(p) : ''))
      .filter((p) => p.length > 0);
    return parts.length > 0 ? parts.join('.') : undefined;
  }
  if (typeof path === 'string' && path.trim().length > 0) {
    return path.trim();
  }
  return undefined;
}

function parseZodIssues(
  issues: ZodIssueLike[],
): { message?: string; fieldErrors?: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const messages: string[] = [];

  for (const issue of issues) {
    const message = asNonEmptyString(issue.message);
    if (!message) continue;
    const path = formatIssuePath(issue.path);
    if (path) {
      if (!fieldErrors[path]) {
        fieldErrors[path] = message;
      }
    }
    messages.push(message);
  }

  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  return {
    message: messages.length > 0 ? messages.join(' ') : undefined,
    fieldErrors: hasFieldErrors ? fieldErrors : undefined,
  };
}

function statusFallback(status?: number): string | undefined {
  if (typeof status !== 'number') return undefined;
  if (STATUS_MESSAGES[status]) return STATUS_MESSAGES[status];
  if (status >= 500) return STATUS_MESSAGES[500];
  if (status >= 400) return 'The request could not be completed. Please try again.';
  return undefined;
}

/**
 * Normalizes an API error body (string, object, zod-style issues, etc.)
 * into a user-facing message. Falls back to a status-based message when
 * the body does not contain a usable message.
 */
export function errorText(body: ApiErrorBody, status?: number): string {
  if (body !== null && body !== undefined) {
    // Plain string body
    const direct = asNonEmptyString(body);
    if (direct) return direct;

    // Zod-style issues (array or { issues | errors })
    const issues = extractZodIssues(body);
    if (issues && issues.length > 0) {
      const { message } = parseZodIssues(issues);
      if (message) return message;
    }

    if (isRecord(body)) {
      // Common message fields
      const message =
        asNonEmptyString(body.message) ??
        asNonEmptyString(body.error) ??
        asNonEmptyString(body.detail) ??
        asNonEmptyString(body.errorMessage) ??
        asNonEmptyString(body.title);
      if (message) return message;

      // Nested error object: { error: { message } }
      if (isRecord(body.error)) {
        const nested =
          asNonEmptyString(body.error.message) ??
          asNonEmptyString(body.error.detail);
        if (nested) return nested;
      }
    }
  }

  return statusFallback(status) ?? DEFAULT_MESSAGE;
}

/**
 * Extracts field-level errors from a zod-style error body, if present.
 */
export function fieldErrorsFromBody(
  body: ApiErrorBody,
): Record<string, string> | undefined {
  const issues = extractZodIssues(body);
  if (!issues || issues.length === 0) return undefined;
  return parseZodIssues(issues).fieldErrors;
}

/**
 * Extracts a machine-readable error code from a body, if present.
 */
export function errorCodeFromBody(body: ApiErrorBody): string | undefined {
  if (!isRecord(body)) return undefined;
  return (
    asNonEmptyString(body.code) ??
    asNonEmptyString(body.errorCode) ??
    asNonEmptyString(body.type)
  );
}

function isAbortError(err: unknown): boolean {
  if (!isRecord(err)) return false;
  return err.name === 'AbortError' || err.code === 'ABORT_ERR';
}

function isTimeoutError(err: unknown): boolean {
  if (!isRecord(err)) return false;
  return err.name === 'TimeoutError' || err.code === 'ETIMEDOUT';
}

function isNetworkError(err: unknown): boolean {
  if (!isRecord(err)) return false;
  if (err.name === 'TypeError' && /fetch|network/i.test(String(err.message ?? ''))) {
    return true;
  }
  const code = typeof err.code === 'string' ? err.code : '';
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ECONNRESET' ||
    code === 'EAI_AGAIN' ||
    code === 'ERR_NETWORK'
  );
}

/**
 * Converts any thrown error (fetch failure, HTTP error, ApiError, zod error,
 * plain string, etc.) into a user-facing message.
 */
export function toUserMessage(err: unknown): string {
  if (err === null || err === undefined) return DEFAULT_MESSAGE;

  if (typeof err === 'string') {
    return asNonEmptyString(err) ?? DEFAULT_MESSAGE;
  }

  if (isAbortError(err)) {
    return 'The request was cancelled.';
  }

  if (isTimeoutError(err)) {
    return TIMEOUT_MESSAGE;
  }

  if (isNetworkError(err)) {
    return NETWORK_MESSAGE;
  }

  if (isRecord(err)) {
    // Already-normalized error
    const normalizedMessage = asNonEmptyString(err.message);
    const status = typeof err.status === 'number' ? err.status : undefined;

    // ZodError instance (has `issues` array)
    if (Array.isArray(err.issues)) {
      const { message } = parseZodIssues(err.issues.filter(isRecord) as ZodIssueLike[]);
      if (message) return message;
    }

    // Error with a `body` field (e.g. ApiError wrapper)
    if ('body' in err && err.body !== undefined) {
      const fromBody = errorText(err.body, status);
      if (fromBody) return fromBody;
    }

    // Error with a `response` field (e.g. fetch wrapper)
    if (isRecord(err.response)) {
      const responseStatus =
        typeof err.response.status === 'number' ? err.response.status : status;
      if ('body' in err.response && err.response.body !== undefined) {
        return errorText(err.response.body, responseStatus);
      }
      if ('data' in err.response && err.response.data !== undefined) {
        return errorText(err.response.data, responseStatus);
      }
      const fallback = statusFallback(responseStatus);
      if (fallback) return fallback;
    }

    if (normalizedMessage) {
      // If the message looks like a raw HTTP status string, prefer status mapping
      if (/^(HTTP\s*)?[45]\d\d\b/i.test(normalizedMessage) && status) {
        return statusFallback(status) ?? normalizedMessage;
      }
      return normalizedMessage;
    }

    if (status !== undefined) {
      return statusFallback(status) ?? DEFAULT_MESSAGE;
    }
  }

  return DEFAULT_MESSAGE;
}

/**
 * Normalizes an error into a structured object with status, code,
 * user-facing message, and optional field errors.
 */
export function normalizeApiError(
  err: unknown,
  status?: number,
): NormalizedApiError {
  const resolvedStatus =
    status ??
    (isRecord(err) && typeof err.status === 'number' ? err.status : undefined);

  let body: unknown;
  if (isRecord(err)) {
    if ('body' in err && err.body !== undefined) {
      body = err.body;
    } else if (isRecord(err.response)) {
      body =
        'body' in err.response && err.response.body !== undefined
          ? err.response.body
          : 'data' in err.response
            ? err.response.data
            : undefined;
    }
  }

  const message = toUserMessage(err);
  const code = errorCodeFromBody(body);
  const fieldErrors = fieldErrorsFromBody(body);

  return {
    status: resolvedStatus,
    code,
    message,
    fieldErrors,
    raw: err,
  };
}

/**
 * Convenience helper to build an Error carrying a normalized, user-facing
 * message. Useful for throwing from API modules.
 */
export class ApiError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly fieldErrors?: Record<string, string>;
  readonly raw?: unknown;

  constructor(normalized: NormalizedApiError) {
    super(normalized.message);
    this.name = 'ApiError';
    this.status = normalized.status;
    this.code = normalized.code;
    this.fieldErrors = normalized.fieldErrors;
    this.raw = normalized.raw;
  }
}

/**
 * Creates an ApiError from a response body and status code.
 */
export function apiErrorFromBody(
  body: ApiErrorBody,
  status?: number,
): ApiError {
  return new ApiError({
    status,
    code: errorCodeFromBody(body),
    message: errorText(body, status),
    fieldErrors: fieldErrorsFromBody(body),
    raw: body,
  });
}

/**
 * Parses a fetch Response into an ApiError, attempting to read the body
 * as JSON first and falling back to text.
 */
export async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let body: unknown;
  try {
    const text = await response.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
  } catch {
    body = undefined;
  }
  return apiErrorFromBody(body, response.status);
}

/**
 * Type guard for zod errors (or zod-like objects with an `issues` array).
 */
export function isZodError(err: unknown): err is z.ZodError {
  return err instanceof z.ZodError || (isRecord(err) && Array.isArray(err.issues));
}
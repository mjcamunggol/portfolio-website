/**
 * Function kit: response envelope, error contract, request IDs, method guard,
 * body size limit and parsing (SRS §4.1). Every handler builds its responses
 * here, never with an ad-hoc `new Response`.
 */
import type { ZodType } from 'zod';

/** SRS §4.1 error table. Add a code to the SRS before adding it here. */
export const ERROR_STATUS = {
  METHOD_NOT_ALLOWED: 405,
  FORBIDDEN_ORIGIN: 403,
  PAYLOAD_TOO_LARGE: 413,
  VALIDATION_FAILED: 422,
  BOT_CHECK_FAILED: 403,
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  MISCONFIGURED: 503,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Default messages: safe to show to a visitor, never carry internals. */
const DEFAULT_MESSAGE: Record<ErrorCode, string> = {
  METHOD_NOT_ALLOWED: 'This method is not allowed here.',
  FORBIDDEN_ORIGIN: 'This request is not allowed from this origin.',
  PAYLOAD_TOO_LARGE: 'The request is too large.',
  VALIDATION_FAILED: 'Some fields are invalid.',
  BOT_CHECK_FAILED: 'The bot check failed. Please try again.',
  UNAUTHORIZED: 'Please sign in again.',
  INVALID_CREDENTIALS: 'That code is not correct.',
  CONFLICT: 'The content changed since you loaded it. Reload and try again.',
  RATE_LIMITED: 'Too many requests. Please try again later.',
  UPSTREAM_ERROR: 'A service we depend on failed. Please try again later.',
  MISCONFIGURED: 'This service is not available right now.',
  INTERNAL: 'Something went wrong. Please try again later.',
};

export interface ApiErrorOptions {
  message?: string;
  /** Seconds; sets the `Retry-After` header (RATE_LIMITED). */
  retryAfter?: number;
  /** Field path → message (VALIDATION_FAILED). */
  fields?: Record<string, string>;
  /** Allowed methods; sets the `Allow` header (METHOD_NOT_ALLOWED). */
  allow?: readonly string[];
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryAfter: number | undefined;
  readonly fields: Record<string, string> | undefined;
  readonly allow: readonly string[] | undefined;

  constructor(code: ErrorCode, options: ApiErrorOptions = {}) {
    super(options.message ?? DEFAULT_MESSAGE[code]);
    this.name = 'ApiError';
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.retryAfter =
      options.retryAfter === undefined ? undefined : Math.max(0, Math.ceil(options.retryAfter));
    this.fields = options.fields;
    this.allow = options.allow;
  }
}

export interface SuccessEnvelope<T> {
  ok: true;
  data: T;
}

export interface ErrorEnvelope {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    retryAfter?: number;
    fields?: Record<string, string>;
  };
}

export type Envelope<T> = SuccessEnvelope<T> | ErrorEnvelope;

export function newRequestId(): string {
  return crypto.randomUUID();
}

function baseHeaders(reqId: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Request-Id', reqId);
  return headers;
}

export interface OkOptions {
  status?: number;
  /** Extra headers, e.g. `Set-Cookie`. The §4.1 headers always win. */
  headers?: HeadersInit;
}

export function ok<T>(reqId: string, data: T, options: OkOptions = {}): Response {
  const body: SuccessEnvelope<T> = { ok: true, data };
  return new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    headers: baseHeaders(reqId, options.headers),
  });
}

export function fail(reqId: string, error: ApiError): Response {
  const body: ErrorEnvelope = { ok: false, error: { code: error.code, message: error.message } };
  if (error.retryAfter !== undefined) body.error.retryAfter = error.retryAfter;
  if (error.fields !== undefined) body.error.fields = error.fields;

  const headers = baseHeaders(reqId);
  if (error.retryAfter !== undefined) headers.set('Retry-After', String(error.retryAfter));
  if (error.allow !== undefined) headers.set('Allow', error.allow.join(', '));

  return new Response(JSON.stringify(body), { status: error.status, headers });
}

export interface RedirectOptions {
  status: 301 | 302;
  /** Defaults to `no-store`, so a browser never keeps a redirect we may change. */
  cacheControl?: string;
}

/** An empty-bodied redirect. `location` must be a same-site path the caller built. */
export function redirect(reqId: string, location: string, options: RedirectOptions): Response {
  if (!location.startsWith('/') || location.startsWith('//')) {
    throw new ApiError('INTERNAL');
  }
  const headers = new Headers({
    Location: location,
    'Cache-Control': options.cacheControl ?? 'no-store',
    'X-Request-Id': reqId,
  });
  return new Response(null, { status: options.status, headers });
}

/** Anything that is not an `ApiError` becomes INTERNAL; its details never reach the client. */
export function toApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('INTERNAL');
}

/** Throws METHOD_NOT_ALLOWED (with `Allow`) unless the method is listed. HEAD is not implied. */
export function assertMethod(request: Request, allowed: readonly string[]): void {
  if (!allowed.includes(request.method.toUpperCase())) {
    throw new ApiError('METHOD_NOT_ALLOWED', { allow: allowed });
  }
}

/**
 * Reads the body as UTF-8 text, refusing more than `maxBytes`. Checks
 * `Content-Length` first, then counts while streaming, since the header can be
 * missing or wrong.
 */
export async function readText(request: Request, maxBytes: number): Promise<string> {
  const declared = request.headers.get('Content-Length');
  if (declared !== null && Number(declared) > maxBytes) {
    throw new ApiError('PAYLOAD_TOO_LARGE');
  }
  if (request.body === null) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ApiError('PAYLOAD_TOO_LARGE');
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Reads and JSON-parses the body within `maxBytes`. Malformed JSON is VALIDATION_FAILED. */
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  const text = await readText(request, maxBytes);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError('VALIDATION_FAILED', {
      message: 'The request body is not valid JSON.',
      fields: { $: 'Invalid JSON' },
    });
  }
}

/** Root-level issues are reported under the `$` key. */
const ROOT_FIELD = '$';

/** Validates with Zod; failures become VALIDATION_FAILED with one message per path. */
export function parseWith<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length === 0 ? ROOT_FIELD : issue.path.map(String).join('.');
    fields[key] ??= issue.message;
  }
  throw new ApiError('VALIDATION_FAILED', { fields });
}

export interface LogLine {
  reqId: string;
  route: string;
  status: number;
  code?: ErrorCode;
  ms: number;
}

/** The only log shape allowed (AGENTS.md, SRS §6.7). Never add bodies or personal data. */
export function logRequest(line: LogLine): void {
  console.log(JSON.stringify(line));
}

export interface HandlerContext {
  request: Request;
  reqId: string;
}

/**
 * Wraps a handler: assigns the request ID, turns thrown errors into the
 * error envelope, and writes the one structured log line. Unexpected errors
 * are logged as INTERNAL with their request ID only.
 */
export function handle<C extends { request: Request }>(
  route: string,
  fn: (context: C & HandlerContext) => Promise<Response> | Response,
): (context: C) => Promise<Response> {
  return async (context) => {
    const reqId = newRequestId();
    const started = Date.now();
    let response: Response;
    let code: ErrorCode | undefined;
    try {
      response = await fn({ ...context, reqId });
    } catch (err) {
      const apiError = toApiError(err);
      code = apiError.code;
      response = fail(reqId, apiError);
    }
    const line: LogLine = { reqId, route, status: response.status, ms: Date.now() - started };
    if (code !== undefined) line.code = code;
    logRequest(line);
    return response;
  };
}

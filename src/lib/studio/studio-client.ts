/**
 * T-46 / FR-10 / FR-11: the browser side of API-03 to API-07. Every call
 * resolves (never throws) to the envelope's data or a typed failure, so the
 * Studio UI handles each error code in one place.
 */
import type { Portfolio } from '../../../shared/schema.ts';

export type ApiFailure = {
  ok: false;
  status: number;
  /** SRS §4.1 code, or NETWORK when the request never got a response. */
  code: string;
  message: string;
  fields?: Record<string, string>;
  retryAfter?: number;
};

export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

export interface LoadedContent {
  content: Portfolio;
  sha: string;
  path: string;
  branch: string;
}

export interface SaveResult {
  commitSha: string;
  newSha: string;
  commitUrl: string;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK', message: 'No connection to the server.' };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return {
      ok: false,
      status: res.status,
      code: 'INTERNAL',
      message: `Unexpected response (HTTP ${res.status}).`,
    };
  }

  if (isRecord(json) && json['ok'] === true) return { ok: true, data: json['data'] as T };
  const e = isRecord(json) && isRecord(json['error']) ? json['error'] : {};
  const failure: ApiFailure = {
    ok: false,
    status: res.status,
    code: typeof e['code'] === 'string' ? e['code'] : 'INTERNAL',
    message: typeof e['message'] === 'string' ? e['message'] : `HTTP ${res.status}`,
  };
  if (isRecord(e['fields'])) {
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(e['fields'])) if (typeof v === 'string') fields[k] = v;
    failure.fields = fields;
  }
  if (typeof e['retryAfter'] === 'number') failure.retryAfter = e['retryAfter'];
  return failure;
}

export const studioApi = {
  session: (f?: FetchLike) =>
    call<{ authenticated: true; expiresAt: string }>('GET', '/api/studio/session', undefined, f),
  login: (code: string, f?: FetchLike) =>
    call<{ expiresAt: string }>('POST', '/api/studio/session', { code }, f),
  logout: (f?: FetchLike) =>
    call<Record<string, never>>('DELETE', '/api/studio/session', undefined, f),
  load: (f?: FetchLike) => call<LoadedContent>('GET', '/api/studio/content', undefined, f),
  save: (content: Portfolio, sha: string, message: string, f?: FetchLike) =>
    call<SaveResult>(
      'PUT',
      '/api/studio/content',
      message.trim() === '' ? { content, sha } : { content, sha, message: message.trim() },
      f,
    ),
};

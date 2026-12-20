/**
 * GitHub Contents API client for Studio (API-06, API-07, architecture §5.5).
 *
 * Every failure becomes an ApiError with a fixed message, so nothing from
 * GitHub (or the token) reaches the client:
 * - 409, or 422 about the `sha`, on PUT → CONFLICT (the optimistic lock, FM-03)
 * - 401, or 403 that is not a rate limit → UPSTREAM_ERROR "GitHub token rejected." (FM-06)
 * - anything else, including network errors and odd payloads → UPSTREAM_ERROR
 *
 * Commits carry no author or committer, so GitHub attributes them to the
 * token's owner (SRS API-07 "attributed to the owner's configured name").
 */
import { z } from 'zod';
import { utf8 } from './crypto.ts';
import { ApiError } from './http.ts';

export interface GitHubConfig {
  token: string;
  /** `owner/name`, already validated by env.ts. */
  repo: string;
  branch: string;
}

export interface FileContents {
  text: string;
  /** Blob sha, the optimistic lock for the next PUT. */
  sha: string;
}

export interface CommitResult {
  commitSha: string;
  newSha: string;
  commitUrl: string;
}

const API_BASE = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const USER_AGENT = 'mjcamunggol-studio';
const TIMEOUT_MS = 10_000;

const Sha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);

const fileSchema = z.object({
  type: z.literal('file'),
  encoding: z.literal('base64'),
  content: z.string(),
  sha: Sha,
});

const putSchema = z.object({
  content: z.object({ sha: Sha }),
  commit: z.object({ sha: Sha, html_url: z.url({ protocol: /^https$/ }) }),
});

const errorSchema = z.object({ message: z.string() });

const TOKEN_REJECTED = 'GitHub token rejected.';
const decoder = new TextDecoder('utf-8', { fatal: true });

function upstream(message?: string): ApiError {
  return new ApiError('UPSTREAM_ERROR', message === undefined ? {} : { message });
}

function contentsUrl(config: GitHubConfig, path: string): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `${API_BASE}/repos/${config.repo}/contents/${encodedPath}`;
}

function headers(config: GitHubConfig): Headers {
  return new Headers({
    Authorization: `Bearer ${config.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': API_VERSION,
    'User-Agent': USER_AGENT,
  });
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw upstream();
  }
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
}

/** Errors shared by GET and PUT. Returns normally only for a 2xx. */
function assertOk(response: Response): void {
  if (response.ok) return;
  if (response.status === 401) throw upstream(TOKEN_REJECTED);
  if (response.status === 403) {
    const rateLimited =
      response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after');
    throw upstream(rateLimited ? undefined : TOKEN_REJECTED);
  }
  throw upstream();
}

function decodeBase64(text: string): string | null {
  const compact = text.replace(/\s+/g, '');
  if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) return null;
  try {
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

function encodeBase64(text: string): string {
  let binary = '';
  for (const byte of utf8(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Reads a text file from the configured branch. */
export async function getContents(config: GitHubConfig, path: string): Promise<FileContents> {
  const url = `${contentsUrl(config, path)}?ref=${encodeURIComponent(config.branch)}`;
  const response = await send(url, { method: 'GET', headers: headers(config) });
  assertOk(response);

  const parsed = fileSchema.safeParse(await readBody(response));
  if (!parsed.success) throw upstream();
  const text = decodeBase64(parsed.data.content);
  if (text === null) throw upstream();
  return { text, sha: parsed.data.sha };
}

/** Replaces a text file on the configured branch, if its blob is still `sha`. */
export async function putContents(
  config: GitHubConfig,
  path: string,
  text: string,
  sha: string,
  message: string,
): Promise<CommitResult> {
  const requestHeaders = headers(config);
  requestHeaders.set('Content-Type', 'application/json');
  const response = await send(contentsUrl(config, path), {
    method: 'PUT',
    headers: requestHeaders,
    body: JSON.stringify({ message, content: encodeBase64(text), sha, branch: config.branch }),
  });

  if (response.status === 409) throw new ApiError('CONFLICT');
  if (response.status === 422) {
    const error = errorSchema.safeParse(await readBody(response));
    if (error.success && /\bsha\b/i.test(error.data.message)) throw new ApiError('CONFLICT');
    throw upstream();
  }
  assertOk(response);

  const parsed = putSchema.safeParse(await readBody(response));
  if (!parsed.success) throw upstream();
  return {
    commitSha: parsed.data.commit.sha,
    newSha: parsed.data.content.sha,
    commitUrl: parsed.data.commit.html_url,
  };
}

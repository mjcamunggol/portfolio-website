/**
 * `/api/studio/content` (API-06, API-07, architecture §5.5).
 *
 * - GET: the latest committed content file from GitHub (not the deployed
 *   copy), with its blob `sha`. The file is returned as parsed JSON without a
 *   schema check, so Studio can still open (and fix) a file that fails it.
 * - PUT {content, sha, message?}: validate against the shared schema, stamp
 *   `lastUpdated`, pretty-print (2 spaces, trailing newline) and commit with
 *   `sha` as the optimistic lock. A stale `sha` is CONFLICT.
 *
 * Order: method → origin → env → session → size → save counter → parse → act.
 * The session comes before the body so an anonymous caller never gets a
 * 512 KB body read and schema-checked (architecture §5.5).
 */
import { z } from 'zod';
import { PortfolioSchema } from '../../../shared/schema.ts';
import { loadStudioContentEnv, type RawEnv, type StudioContentEnv } from '../../_lib/env.ts';
import { getContents, putContents, type GitHubConfig } from '../../_lib/github.ts';
import { ApiError, assertMethod, handle, ok, parseWith, readJson } from '../../_lib/http.ts';
import { assertOrigin } from '../../_lib/origin.ts';
import { consume, RULES } from '../../_lib/ratelimit.ts';
import { requireSession } from '../../_lib/session.ts';

const ROUTE = '/api/studio/content';
const ALLOWED_METHODS = ['GET', 'PUT'] as const;
/** SRS §4.2 API-07 body limit. */
const MAX_BODY_BYTES = 512 * 1024;
const COMMIT_PREFIX = 'content(studio): ';
const DEFAULT_COMMIT_MESSAGE = 'update portfolio content';

const saveSchema = z.strictObject({
  content: PortfolioSchema,
  sha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, 'Invalid sha'),
  message: z
    .string()
    .trim()
    .max(72, 'At most 72 characters')
    .regex(/^[^\r\n]*$/, 'Must be a single line')
    .optional(),
});

interface ContentContext {
  request: Request;
  env: RawEnv;
}

function githubConfig(config: StudioContentEnv): GitHubConfig {
  return { token: config.GITHUB_TOKEN, repo: config.GITHUB_REPO, branch: config.GITHUB_BRANCH };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `parsed` with its object keys in the order they had in `raw`. Zod rebuilds
 * objects in schema order, which would reorder the committed file on every
 * save; the values (e.g. trimmed strings) still come from `parsed`.
 */
export function withKeyOrder(parsed: unknown, raw: unknown): unknown {
  if (Array.isArray(parsed)) {
    return parsed.map((item, i) => withKeyOrder(item, Array.isArray(raw) ? raw[i] : undefined));
  }
  if (!isRecord(parsed)) return parsed;
  const source = isRecord(raw) ? raw : {};
  const keys = [
    ...Object.keys(source).filter((k) => Object.hasOwn(parsed, k)),
    ...Object.keys(parsed).filter((k) => !Object.hasOwn(source, k)),
  ];
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = withKeyOrder(parsed[key], source[key]);
  return out;
}

/** Today as `YYYY-MM-DD` (UTC), the schema's `lastUpdated` format. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export const onRequest = handle<ContentContext>(ROUTE, async ({ request, env, reqId }) => {
  assertMethod(request, ALLOWED_METHODS);
  assertOrigin(request);
  const config = loadStudioContentEnv(env);
  const session = await requireSession(request, config.SESSION_SECRET);

  if (request.method.toUpperCase() === 'GET') {
    const file = await getContents(githubConfig(config), config.CONTENT_PATH);
    let content: unknown;
    try {
      content = JSON.parse(file.text);
    } catch {
      throw new ApiError('UPSTREAM_ERROR', { message: 'The committed content is not valid JSON.' });
    }
    return ok(reqId, {
      content,
      sha: file.sha,
      path: config.CONTENT_PATH,
      branch: config.GITHUB_BRANCH,
    });
  }

  // PUT, the only method left after assertMethod.
  const raw = await readJson(request, MAX_BODY_BYTES);
  await consume(config.RATE_LIMIT, RULES.studioSavesPerSession, String(session.iat));
  const body = parseWith(saveSchema, raw);

  const submitted = isRecord(raw) ? raw['content'] : undefined;
  const content = withKeyOrder({ ...body.content, lastUpdated: today() }, submitted);
  const text = `${JSON.stringify(content, null, 2)}\n`;
  const summary =
    body.message === undefined || body.message === '' ? DEFAULT_COMMIT_MESSAGE : body.message;
  const message = COMMIT_PREFIX + summary;

  const result = await putContents(
    githubConfig(config),
    config.CONTENT_PATH,
    text,
    body.sha,
    message,
  );
  return ok(reqId, result);
});

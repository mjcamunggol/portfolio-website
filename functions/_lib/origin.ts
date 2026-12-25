/**
 * Origin allowlist (SRS §6.1). Checked on every POST, PUT and DELETE; a
 * missing or unlisted `Origin` is FORBIDDEN_ORIGIN. There is no `Referer`
 * fallback.
 */
import { ApiError } from './http.ts';

const PRODUCTION_ORIGINS: ReadonlySet<string> = new Set([
  'https://mjcamunggol.com',
  'https://www.mjcamunggol.com',
]);

/**
 * This project's `<name>.pages.dev` host, for preview deployments
 * (`https://<hash-or-branch>.<name>.pages.dev`). `null` until the owner
 * confirms the name (architecture, ADR-04 note), so previews are refused:
 * the allowlist fails closed rather than trusting every `*.pages.dev`.
 */
export const PAGES_PROJECT_HOST: string | null = null;

const UNSAFE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface OriginPolicy {
  /** Overrides `PAGES_PROJECT_HOST`; for tests. */
  pagesProjectHost?: string | null;
}

/**
 * Whether `origin` may call an API served at `requestUrl`. `http://localhost:*`
 * is accepted only when the API itself is being served from a local host
 * (`wrangler pages dev`), so it is never accepted in production.
 */
export function isAllowedOrigin(
  origin: string,
  requestUrl: string,
  policy: OriginPolicy = {},
): boolean {
  if (PRODUCTION_ORIGINS.has(origin)) return true;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  // An Origin header is exactly scheme://host[:port]; reject anything else.
  if (parsed.origin !== origin) return false;

  const pagesHost =
    policy.pagesProjectHost === undefined ? PAGES_PROJECT_HOST : policy.pagesProjectHost;
  if (pagesHost !== null && parsed.protocol === 'https:' && parsed.port === '') {
    const suffix = `.${pagesHost}`;
    const label = parsed.hostname.slice(0, -suffix.length);
    if (parsed.hostname.endsWith(suffix) && /^[a-z0-9-]+$/.test(label)) return true;
  }

  if (parsed.protocol === 'http:' && parsed.hostname === 'localhost') {
    return LOCAL_HOSTNAMES.has(new URL(requestUrl).hostname);
  }

  return false;
}

/** Throws FORBIDDEN_ORIGIN for an unsafe method without an allowlisted `Origin`. GET and HEAD pass. */
export function assertOrigin(request: Request, policy: OriginPolicy = {}): void {
  if (!UNSAFE_METHODS.has(request.method.toUpperCase())) return;
  const origin = request.headers.get('Origin');
  if (origin === null || !isAllowedOrigin(origin, request.url, policy)) {
    throw new ApiError('FORBIDDEN_ORIGIN');
  }
}

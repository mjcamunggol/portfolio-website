/**
 * `/api/studio/session` (API-03 to API-05, architecture §5.4).
 *
 * - POST {code}: sign in. Refused with RATE_LIMITED once an IP has 5 failed
 *   attempts in the current 15-minute window (only failures are counted; KV
 *   down fails closed). The passcode is compared in constant time.
 * - GET: `{ authenticated: true, expiresAt }` for a valid session, else 401.
 * - DELETE: needs a valid session; clears the cookie and returns `{}`.
 *
 * Order (AGENTS.md): method → origin → env → size → parse → rate limit/auth → act.
 */
import { z } from 'zod';
import { timingSafeEqualText } from '../../_lib/crypto.ts';
import { loadStudioSessionEnv, type RawEnv } from '../../_lib/env.ts';
import { ApiError, assertMethod, handle, ok, parseWith, readJson } from '../../_lib/http.ts';
import { assertOrigin } from '../../_lib/origin.ts';
import { check, ipSubject, record, RULES } from '../../_lib/ratelimit.ts';
import {
  clearSessionCookie,
  expiresAtIso,
  issueSession,
  requireSession,
  sessionCookie,
} from '../../_lib/session.ts';

const ROUTE = '/api/studio/session';
const ALLOWED_METHODS = ['GET', 'POST', 'DELETE'] as const;
/** SRS §4.2 API-03 body limit. */
const MAX_BODY_BYTES = 1024;

const loginSchema = z.strictObject({
  code: z.string().min(1, 'Enter the access code'),
});

interface SessionContext {
  request: Request;
  env: RawEnv;
}

export const onRequest = handle<SessionContext>(ROUTE, async ({ request, env, reqId }) => {
  assertMethod(request, ALLOWED_METHODS);
  assertOrigin(request);
  const config = loadStudioSessionEnv(env);

  switch (request.method.toUpperCase()) {
    case 'POST': {
      const { code } = parseWith(loginSchema, await readJson(request, MAX_BODY_BYTES));
      const subject = await ipSubject(request, config.RATE_LIMIT_SALT);
      await check(config.RATE_LIMIT, RULES.studioLoginFailures, subject);

      if (!(await timingSafeEqualText(code, config.STUDIO_ACCESS_CODE))) {
        await record(config.RATE_LIMIT, RULES.studioLoginFailures, subject);
        throw new ApiError('INVALID_CREDENTIALS');
      }

      const session = await issueSession(config.SESSION_SECRET);
      return ok(
        reqId,
        { expiresAt: session.expiresAt },
        { headers: { 'Set-Cookie': sessionCookie(session.token) } },
      );
    }

    case 'GET': {
      const session = await requireSession(request, config.SESSION_SECRET);
      return ok(reqId, { authenticated: true, expiresAt: expiresAtIso(session) });
    }

    default: {
      // DELETE, the only method left after assertMethod.
      await requireSession(request, config.SESSION_SECRET);
      return ok(reqId, {}, { headers: { 'Set-Cookie': clearSessionCookie() } });
    }
  }
});

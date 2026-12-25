/**
 * `GET /project?slug=<slug>` legacy redirect (API-09, FR-13, SRS §5).
 *
 * v1 served every project from `/project?slug=X`. `_redirects` cannot match
 * query strings, so this Function does it: a known slug goes to
 * `/projects/<slug>` (301), anything else to `/projects` (301). "Known"
 * means a visible project, from the build-time list in
 * `functions/_generated/project-slugs.json`. The slug is only ever compared
 * with that list, so the Location is always one we built.
 *
 * Only a known-slug redirect may be cached (1 hour); the fallback is
 * `no-store`, so a project that becomes visible later is reachable at once.
 * `/project.html?slug=` re-exports this handler (`project.html.ts`).
 */
import { z } from 'zod';
import generated from './_generated/project-slugs.json';
import type { RawEnv } from './_lib/env.ts';
import { ApiError, assertMethod, handle, redirect } from './_lib/http.ts';

const ROUTE = '/project';
const ALLOWED = ['GET', 'HEAD'] as const;
const KNOWN_CACHE = 'public, max-age=3600';

const SlugsSchema = z.strictObject({ slugs: z.array(z.string().regex(/^[a-z0-9-]+$/)) });

function loadSlugs(): ReadonlySet<string> {
  const parsed = SlugsSchema.safeParse(generated);
  if (!parsed.success) throw new ApiError('MISCONFIGURED');
  return new Set(parsed.data.slugs);
}

/** The redirect target for a legacy URL; uses the first `slug` parameter only. */
export function legacyTarget(url: URL, known: ReadonlySet<string>): string {
  const slug = url.searchParams.get('slug');
  return slug !== null && known.has(slug) ? `/projects/${slug}` : '/projects';
}

interface Ctx {
  request: Request;
  env: RawEnv;
}

export const onRequest = handle<Ctx>(ROUTE, ({ request, reqId }) => {
  assertMethod(request, ALLOWED);
  const target = legacyTarget(new URL(request.url), loadSlugs());
  return redirect(reqId, target, {
    status: 301,
    cacheControl: target === '/projects' ? 'no-store' : KNOWN_CACHE,
  });
});

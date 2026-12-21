/**
 * T-30 / FR-15, FR-12: pure helpers for the `<head>`: canonical paths,
 * JSON-LD (`Person` on Home, `CreativeWork` per project) and the analytics
 * token check. Every value comes from content props; nothing is hard-coded.
 *
 * JSON-LD never carries the email, phone or Viber link: structured data is
 * what scrapers harvest, and search engines do not need them.
 */
import type { Content, Profile, Project } from './content.ts';

export type JsonLd = Record<string, unknown>;

/** build.format 'file' yields /index.html and /page.html; canonical URLs are clean. */
export function canonicalPath(pathname: string): string {
  return pathname.replace(/(?:\/index)?\.html$/, '') || '/';
}

export function personJsonLd(
  profile: Profile,
  education: ReturnType<Content['getEducation']>,
  site: URL,
): JsonLd {
  const sameAs = [profile.socials.github, profile.socials.linkedin].filter(
    (url): url is string => url !== undefined && url.startsWith('https://'),
  );
  const person: JsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: profile.fullName,
    alternateName: profile.displayName,
    jobTitle: profile.title,
    url: new URL('/', site).href,
    homeLocation: { '@type': 'Place', name: profile.location },
  };
  const school = education[0];
  if (school) person['alumniOf'] = { '@type': 'CollegeOrUniversity', name: school.institution };
  if (profile.photo) person['image'] = new URL(profile.photo.src, site).href;
  if (sameAs.length > 0) person['sameAs'] = sameAs;
  return person;
}

export function projectJsonLd(project: Project, profile: Profile, site: URL): JsonLd {
  const work: JsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    name: project.title,
    headline: project.headline,
    description: project.summary,
    url: new URL(`/projects/${project.slug}`, site).href,
    genre: project.category,
    creator: { '@type': 'Person', name: profile.fullName, url: new URL('/', site).href },
  };
  if (project.tags.length > 0) work['keywords'] = project.tags.join(', ');
  return work;
}

/**
 * JSON for a `<script type="application/ld+json">` body. `<`, `>` and `&` are
 * written as \u escapes, so content can never end the element or open a comment.
 */
export function serializeJsonLd(value: JsonLd): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * FR-12: the Cloudflare Web Analytics token from `PUBLIC_CF_ANALYTICS_TOKEN`.
 * Unset or empty means no beacon (local builds, tests). Anything that is not a
 * plain alphanumeric token fails the build instead of reaching the page.
 */
export function analyticsToken(raw: string | undefined): string | undefined {
  const token = raw?.trim() ?? '';
  if (token === '') return undefined;
  if (!/^[A-Za-z0-9]{16,64}$/.test(token)) {
    throw new Error('PUBLIC_CF_ANALYTICS_TOKEN is not a valid Cloudflare Web Analytics token.');
  }
  return token;
}

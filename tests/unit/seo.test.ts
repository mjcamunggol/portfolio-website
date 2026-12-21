import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContent } from '../../src/lib/content.ts';
import {
  analyticsToken,
  canonicalPath,
  personJsonLd,
  projectJsonLd,
  serializeJsonLd,
} from '../../src/lib/seo.ts';
import { THEME_SCRIPT, THEME_STORAGE_KEY, themeScriptHash } from '../../src/lib/theme.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

const SITE = new URL('https://mjcamunggol.com');

describe('T-30 canonical paths (FR-15)', () => {
  it.each([
    ['/index.html', '/'],
    ['/', '/'],
    ['/resume.html', '/resume'],
    ['/projects/foo.html', '/projects/foo'],
    ['/projects/index.html', '/projects'],
    ['/privacy', '/privacy'],
  ])('%s → %s', (input, expected) => {
    expect(canonicalPath(input)).toBe(expected);
  });
});

describe('T-30 JSON-LD (FR-15)', () => {
  it('builds a Person from the profile, with no phone or email', () => {
    const data = validPortfolio();
    data.profile.contact.showPhone = true;
    data.profile.contact.phone = '+63 900 000 0000';
    const content = createContent(data);
    const person = personJsonLd(content.getProfile(), content.getEducation(), SITE);
    expect(person).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: data.profile.fullName,
      alternateName: data.profile.displayName,
      jobTitle: data.profile.title,
      url: 'https://mjcamunggol.com/',
    });
    const text = JSON.stringify(person);
    expect(text).not.toContain(data.profile.contact.email);
    expect(text).not.toContain('+63');
    expect(text).not.toContain('viber');
  });

  it('lists only https social profiles in sameAs', () => {
    const data = validPortfolio();
    data.profile.socials = {
      github: 'https://github.com/example',
      viber: 'viber://chat?number=639000000000',
    };
    const content = createContent(data);
    const person = personJsonLd(content.getProfile(), content.getEducation(), SITE);
    expect(person['sameAs']).toEqual(['https://github.com/example']);
  });

  it('names the first institution as alumniOf and the location as homeLocation', () => {
    const data = validPortfolio();
    const content = createContent(data);
    const person = personJsonLd(content.getProfile(), content.getEducation(), SITE);
    expect(person['alumniOf']).toEqual({
      '@type': 'CollegeOrUniversity',
      name: data.education[0]?.institution,
    });
    expect(person['homeLocation']).toEqual({ '@type': 'Place', name: data.profile.location });
  });

  it('builds a CreativeWork for a project', () => {
    const data = validPortfolio();
    const content = createContent(data);
    const project = content.getProjects()[0];
    if (!project) throw new Error('fixture has no visible project');
    const work = projectJsonLd(project, content.getProfile(), SITE);
    expect(work).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'CreativeWork',
      name: project.title,
      headline: project.headline,
      description: project.summary,
      url: `https://mjcamunggol.com/projects/${project.slug}`,
      creator: { '@type': 'Person', name: data.profile.fullName },
    });
  });

  it('serializes so the text can never close the script element', () => {
    const text = serializeJsonLd({ name: '</script><script>alert(1)</script> & <!--' });
    expect(text).not.toMatch(/[<>&]/);
    expect(JSON.parse(text)).toEqual({ name: '</script><script>alert(1)</script> & <!--' });
  });
});

describe('T-30 analytics token (FR-12)', () => {
  it('is undefined when unset or empty, so no beacon is rendered', () => {
    expect(analyticsToken(undefined)).toBeUndefined();
    expect(analyticsToken('')).toBeUndefined();
    expect(analyticsToken('   ')).toBeUndefined();
  });

  it('accepts a hex token', () => {
    expect(analyticsToken('0123456789abcdef0123456789abcdef')).toBe(
      '0123456789abcdef0123456789abcdef',
    );
  });

  it('fails the build on a malformed token rather than render it', () => {
    expect(() => analyticsToken('abc"}<script>')).toThrow(/PUBLIC_CF_ANALYTICS_TOKEN/);
  });
});

describe('T-30 theme script (FR-14)', () => {
  it('keeps the v1 storage key and never touches cookies', () => {
    expect(THEME_STORAGE_KEY).toBe('portfolio-theme');
    expect(THEME_SCRIPT).toContain(`'${THEME_STORAGE_KEY}'`);
    expect(THEME_SCRIPT).not.toMatch(/cookie/i);
  });

  it('publishes the sha256 of the exact script text for the CSP', () => {
    const expected = createHash('sha256').update(THEME_SCRIPT, 'utf8').digest('base64');
    expect(themeScriptHash()).toBe(`'sha256-${expected}'`);
  });

  function run(stored: string | null, prefersDark: boolean, storageThrows = false): string {
    const root = { dataset: {} as Record<string, string>, style: { colorScheme: '' } };
    const window = {
      localStorage: {
        getItem: (key: string) => {
          if (storageThrows) throw new Error('blocked');
          return key === THEME_STORAGE_KEY ? stored : null;
        },
      },
      matchMedia: (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' && prefersDark }),
    };
    const document = { documentElement: root };
    new Function('window', 'document', 'localStorage', 'matchMedia', THEME_SCRIPT)(
      window,
      document,
      window.localStorage,
      window.matchMedia,
    );
    expect(root.style.colorScheme).toBe(root.dataset['theme']);
    return root.dataset['theme'] ?? '';
  }

  it.each([
    ['a saved light override', 'light', true, 'light'],
    ['a saved dark override', 'dark', false, 'dark'],
    ['no override, system dark', null, true, 'dark'],
    ['no override, system light', null, false, 'light'],
    ['a junk value, system dark', 'purple', true, 'dark'],
  ] as const)('applies %s', (_label, stored, prefersDark, expected) => {
    expect(run(stored, prefersDark)).toBe(expected);
  });

  it('falls back to the system theme when storage is blocked', () => {
    expect(run(null, true, true)).toBe('dark');
  });
});

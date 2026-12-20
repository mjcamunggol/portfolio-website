import { describe, expect, it } from 'vitest';
import {
  PortfolioSchema,
  collectPublicPaths,
  formatIssues,
  type Portfolio,
} from '../../shared/schema.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

/** Parse a mutated fixture and return its issues as { "path": "message" }. */
function issuesOf(mutate: (d: Portfolio) => void): Record<string, string> {
  const data = validPortfolio();
  mutate(data);
  const result = PortfolioSchema.safeParse(data);
  if (result.success) return {};
  return formatIssues(result.error);
}

describe('T-TEST-01 / FR-17 portfolio schema v2', () => {
  it('accepts the valid fixture', () => {
    const result = PortfolioSchema.safeParse(validPortfolio());
    expect(result.error?.issues).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it('rejects unknown fields (strict objects)', () => {
    const issues = issuesOf((d) => Object.assign(d.profile, { brandMark: 'X' }));
    expect(Object.keys(issues)).toContain('profile');
  });

  it('rejects a duplicate project slug', () => {
    const issues = issuesOf((d) => {
      const copy = structuredClone(d.projects[0]!);
      copy.id = 'beta';
      copy.order = 2;
      d.projects.push(copy);
    });
    expect(issues['projects.1.slug']).toMatch(/Duplicate slug "alpha"/);
  });

  it('rejects a duplicate project order', () => {
    const issues = issuesOf((d) => {
      const copy = structuredClone(d.projects[0]!);
      copy.id = 'beta';
      copy.slug = 'beta';
      d.projects.push(copy);
    });
    expect(issues['projects.1.order']).toMatch(/Duplicate order/);
  });

  it('rejects duplicate ids in other collections', () => {
    const issues = issuesOf((d) => d.certifications.push(structuredClone(d.certifications[0]!)));
    expect(issues['certifications.1.id']).toMatch(/Duplicate id "cert"/);
  });

  it('requires at least one audience, without repeats', () => {
    expect(issuesOf((d) => (d.projects[0]!.audiences = []))['projects.0.audiences']).toMatch(
      /At least one audience/,
    );
    expect(
      issuesOf((d) => (d.projects[0]!.audiences = ['engineering', 'engineering']))[
        'projects.0.audiences'
      ],
    ).toMatch(/must not repeat/);
  });

  it('rejects a non-https URL', () => {
    const issues = issuesOf((d) => (d.projects[0]!.links.github = 'http://github.com/x'));
    expect(issues['projects.0.links.github']).toMatch(/https/);
  });

  it('rejects media paths with spaces or uppercase letters', () => {
    expect(
      issuesOf((d) => (d.certifications[0]!.pdfUrl = '/certificates/Linear circuits.pdf'))[
        'certifications.0.pdfUrl'
      ],
    ).toMatch(/\/public path/);
  });

  it('rejects slugs that are not kebab-case', () => {
    expect(issuesOf((d) => (d.projects[0]!.slug = 'Alpha_1'))['projects.0.slug']).toMatch(
      /kebab-case/,
    );
  });

  it('rejects a resume projectOrder that names an unknown slug', () => {
    const issues = issuesOf((d) => (d.resume.variants.engineering.projectOrder = ['nope']));
    expect(issues['resume.variants.engineering.projectOrder.0']).toMatch(/Unknown project slug/);
  });

  it('rejects a resume variant whose path or audience is swapped', () => {
    const issues = issuesOf((d) => {
      d.resume.variants.automation.audience = 'engineering' as 'automation';
    });
    expect(Object.keys(issues)).toContain('resume.variants.automation.audience');
  });

  it('requires a phone number when showPhone is true', () => {
    const issues = issuesOf((d) => (d.profile.contact.showPhone = true));
    expect(issues['profile.contact.phone']).toMatch(/no phone number/);
  });

  it('rejects an invalid viber link', () => {
    const issues = issuesOf((d) => (d.profile.socials.viber = 'https://viber.com/x'));
    expect(issues['profile.socials.viber']).toMatch(/viber:\/\//);
  });

  it('collects every referenced public path once', () => {
    expect(collectPublicPaths(validPortfolio()).sort()).toEqual(
      [
        '/certificates/cert.pdf',
        '/certificates/thumbs/cert.webp',
        '/media/alpha-1.webp',
        '/media/alpha-poster.webp',
        '/media/alpha.mp4',
        '/media/stack/python.png',
      ].sort(),
    );
  });
});

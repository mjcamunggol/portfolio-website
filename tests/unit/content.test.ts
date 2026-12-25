import { describe, expect, it } from 'vitest';
import type { Portfolio } from '../../shared/schema.ts';
import { createContent } from '../../src/lib/content.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

const withProjects = (): Portfolio => {
  const d = validPortfolio();
  const base = d.projects[0]!;
  d.projects = [
    { ...base, id: 'c', slug: 'c', order: 3, category: 'Web', audiences: ['automation'] },
    { ...base, id: 'a', slug: 'a', order: 1, category: 'Hardware', audiences: ['engineering'] },
    { ...base, id: 'h', slug: 'h', order: 2, category: 'Web', visible: false },
    { ...base, id: 'b', slug: 'b', order: 4, featured: false, category: 'AI' },
  ];
  return d;
};

const slugs = (projects: { slug: string }[]) => projects.map((p) => p.slug);

describe('T-16 / T-TEST-02 content getters (FR-03, FR-04, FR-05)', () => {
  it('returns visible projects ordered by order, with neither audience hidden by default', () => {
    expect(slugs(createContent(withProjects()).getProjects())).toEqual(['a', 'c', 'b']);
  });

  it('filters projects by audience, featured and category', () => {
    const c = createContent(withProjects());
    expect(slugs(c.getProjects({ audience: 'engineering' }))).toEqual(['a', 'b']);
    expect(slugs(c.getProjects({ featured: true }))).toEqual(['a', 'c']);
    expect(slugs(c.getProjects({ category: 'Web' }))).toEqual(['c']);
    expect(slugs(c.getProjects({ audience: 'automation', featured: true }))).toEqual(['c']);
  });

  it('finds a visible project by slug, with its previous and next neighbours', () => {
    const c = createContent(withProjects());
    expect(c.getProject('c')).toMatchObject({
      project: { slug: 'c' },
      previous: { slug: 'a' },
      next: { slug: 'b' },
    });
    expect(c.getProject('a')).toMatchObject({ previous: undefined, next: { slug: 'c' } });
    expect(c.getProject('b')).toMatchObject({ previous: { slug: 'c' }, next: undefined });
  });

  it('treats hidden and unknown slugs as not found', () => {
    const c = createContent(withProjects());
    expect(c.getProject('h')).toBeUndefined();
    expect(c.getProject('nope')).toBeUndefined();
  });

  it('lists the categories of visible projects in project order, once each', () => {
    expect(createContent(withProjects()).getCategories()).toEqual(['Hardware', 'Web', 'AI']);
  });

  it('filters skills and experience by audience only when asked', () => {
    const c = createContent(validPortfolio());
    expect(c.getSkills().map((s) => s.id)).toEqual(['ai']);
    expect(c.getSkills({ audience: 'automation' })).toEqual([]);
    expect(c.getExperience().map((e) => e.id)).toEqual(['job']);
    expect(c.getExperience({ audience: 'engineering' })).toEqual([]);
  });

  it('filters certifications by featured only when asked', () => {
    const d = validPortfolio();
    d.certifications.push({ ...d.certifications[0]!, id: 'other', featured: false });
    const c = createContent(d);
    expect(c.getCertifications().map((x) => x.id)).toEqual(['cert', 'other']);
    expect(c.getCertifications({ featured: true }).map((x) => x.id)).toEqual(['cert']);
  });

  it('leaves the phone out of the public profile unless showPhone is true', () => {
    const d = validPortfolio();
    d.profile.contact.phone = '+63 900 000 0000';
    expect(createContent(d).getProfile().contact.phone).toBeUndefined();
    d.profile.contact.showPhone = true;
    expect(createContent(d).getProfile().contact.phone).toBe('+63 900 000 0000');
  });

  it('builds both resume variants', () => {
    const c = createContent(validPortfolio());
    expect(c.getResume('engineering').path).toBe('/resume');
    expect(c.getResume('automation').path).toBe('/resume/va');
  });
});

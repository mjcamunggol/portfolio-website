import { describe, expect, it } from 'vitest';
import type { Audience, Portfolio, Project } from '../../shared/schema.ts';
import { selectResume } from '../../src/lib/resume.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

const project = (order: number, audiences: Audience[], extra: Partial<Project> = {}): Project => {
  const base = validPortfolio().projects[0]!;
  return { ...base, id: `p${order}`, slug: `p${order}`, order, audiences, ...extra };
};

/** Projects p1…p6, stored out of order, with a mix of audiences and one hidden. */
const data = (): Portfolio => {
  const d = validPortfolio();
  d.projects = [
    project(4, ['engineering']),
    project(1, ['engineering', 'automation']),
    project(3, ['automation']),
    project(2, ['engineering'], { visible: false }),
    project(6, ['engineering', 'automation']),
    project(5, ['engineering']),
  ];
  d.resume.maxProjects = 3;
  return d;
};

const slugs = (projects: { slug: string }[]) => projects.map((p) => p.slug);

describe('T-16 / T-TEST-02 resume selection (FR-07, FR-03)', () => {
  it('uses the variant copy and path', () => {
    const r = selectResume(data(), 'automation');
    expect(r).toMatchObject({
      variant: 'automation',
      path: '/resume/va',
      headline: 'VA headline',
      summary: 'VA summary.',
    });
  });

  it('selects visible projects of the variant audience, by order, up to maxProjects', () => {
    expect(slugs(selectResume(data(), 'engineering').projects)).toEqual(['p1', 'p4', 'p5']);
    expect(slugs(selectResume(data(), 'automation').projects)).toEqual(['p1', 'p3', 'p6']);
  });

  it('uses projectOrder when the variant sets it, still skipping hidden projects', () => {
    const d = data();
    d.resume.variants.engineering.projectOrder = ['p6', 'p2', 'p3', 'p1', 'p4'];
    expect(slugs(selectResume(d, 'engineering').projects)).toEqual(['p6', 'p3', 'p1']);
  });

  it('prefers resumeSummary for each project and falls back to summary', () => {
    const d = data();
    d.projects[1]!.resumeSummary = 'Short resume line.';
    const [first, second] = selectResume(d, 'engineering').projects;
    expect(first).toMatchObject({ slug: 'p1', summary: 'Short resume line.' });
    expect(second).toMatchObject({ slug: 'p4', summary: 'Summary.' });
  });

  it('filters skills, experience and additional projects by audience', () => {
    const d = data();
    d.skills.push({ id: 'ops', category: 'Ops', items: ['Zapier'], audiences: ['automation'] });
    d.resume.additionalProjects = [
      { title: 'Both', summary: 'x', audiences: ['engineering', 'automation'] },
      { title: 'VA only', summary: 'y', audiences: ['automation'] },
    ];
    const eng = selectResume(d, 'engineering');
    const va = selectResume(d, 'automation');
    expect(eng.skills.map((s) => s.id)).toEqual(['ai']);
    expect(va.skills.map((s) => s.id)).toEqual(['ops']);
    expect(eng.experience.map((e) => e.id)).toEqual([]);
    expect(va.experience.map((e) => e.id)).toEqual(['job']);
    expect(eng.additionalProjects.map((a) => a.title)).toEqual(['Both']);
    expect(va.additionalProjects.map((a) => a.title)).toEqual(['Both', 'VA only']);
  });

  it('keeps all education, in document order', () => {
    const d = data();
    d.education.push({ id: 'hs', institution: 'HS', degree: 'STEM', period: '2020', details: [] });
    expect(selectResume(d, 'automation').education.map((e) => e.id)).toEqual(['school', 'hs']);
  });

  it('lists featured certifications in document order, up to maxCerts', () => {
    const d = data();
    const cert = d.certifications[0]!;
    d.certifications = [
      { ...cert, id: 'c1' },
      { ...cert, id: 'c2', featured: false },
      { ...cert, id: 'c3' },
      { ...cert, id: 'c4' },
    ];
    d.resume.maxCerts = 2;
    expect(selectResume(d, 'engineering').certifications.map((c) => c.id)).toEqual(['c1', 'c3']);
    d.resume.maxCerts = 0;
    expect(selectResume(d, 'engineering').certifications).toEqual([]);
  });

  it('includes the phone only when showPhone is true', () => {
    const d = data();
    d.profile.contact.phone = '+63 900 000 0000';
    expect(selectResume(d, 'engineering').contact.phone).toBeUndefined();
    d.profile.contact.showPhone = true;
    expect(selectResume(d, 'engineering').contact.phone).toBe('+63 900 000 0000');
  });

  it('does not mutate its input', () => {
    const d = data();
    const before = structuredClone(d);
    selectResume(d, 'engineering');
    selectResume(d, 'automation');
    expect(d).toEqual(before);
  });
});

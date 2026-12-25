import { describe, expect, it } from 'vitest';
import { buildProjectSlugs } from '../../scripts/build-project-slugs.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

describe('T-28 build-project-slugs (API-09, FR-13)', () => {
  it('lists the visible project slugs in content order', () => {
    const data = validPortfolio();
    const visible = data.projects.filter((p) => p.visible).map((p) => p.slug);
    expect(buildProjectSlugs(data)).toEqual({ slugs: visible });
  });

  it('leaves out hidden projects, which have no page', () => {
    const data = validPortfolio();
    const first = data.projects[0];
    if (!first) throw new Error('fixture has no project');
    data.projects.push({ ...first, id: 'secret', slug: 'secret', visible: false });
    expect(buildProjectSlugs(data).slugs).not.toContain('secret');
  });
});

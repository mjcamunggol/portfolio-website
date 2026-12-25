import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PortfolioSchema, collectPublicPaths } from '../../shared/schema.ts';
import {
  findMissing,
  findUnreferenced,
  planMediaMove,
  renderReport,
} from '../../scripts/migrate-media.ts';

describe('T-12 media move', () => {
  it('plans kebab-case targets with the content migration mapping', () => {
    expect(planMediaMove(['pictures/MC.png', 'certificate/intro_to_AI.pdf'])).toEqual([
      { from: 'certificate/intro_to_AI.pdf', to: '/certificates/intro-to-ai.pdf' },
      { from: 'pictures/MC.png', to: '/media/mc.png' },
    ]);
  });

  it('refuses two sources that land on one target', () => {
    expect(() => planMediaMove(['pictures/Raw Notes.png', 'pictures/raw_notes.png'])).toThrow(
      /both map to \/media\/raw-notes.png/,
    );
  });

  it('separates unreferenced files and missing references', () => {
    const plan = planMediaMove(['pictures/a.png', 'pictures/a.webp', 'pictures/b.png']);
    const refs = ['/media/a.webp', '/media/gone.webp'];
    expect(findUnreferenced(plan, refs).map((f) => f.to)).toEqual(['/media/a.png', '/media/b.png']);
    expect(findMissing(plan, refs)).toEqual(['/media/gone.webp']);
  });

  it('counts a file made from a v1 file as provided, only while that file exists', () => {
    const plan = planMediaMove(['pictures/Shots.pdf']);
    const derived = new Map([['/media/shot-1.webp', 'pictures/Shots.pdf']]);
    expect(findMissing(plan, ['/media/shot-1.webp'], derived)).toEqual([]);
    expect(findMissing(planMediaMove([]), ['/media/shot-1.webp'], derived)).toEqual([
      '/media/shot-1.webp',
    ]);
    const report = renderReport(plan, ['/media/shot-1.webp'], new Map(), derived);
    expect(report).toContain('Source of `/media/shot-1.webp`, which is used');
  });

  it('explains why each unreferenced file is kept', () => {
    const plan = planMediaMove(['pictures/a.png', 'pictures/b.png', 'pictures/icon.png']);
    const report = renderReport(
      findUnreferenced(plan, ['/media/a.webp']),
      ['/media/a.webp'],
      new Map([['pictures/icon.png', ['`index.html`']]]),
    );
    expect(report).toContain('Original of `/media/a.webp`');
    expect(report).toContain('| `pictures/b.png` | `/media/b.png` | Not referenced');
    expect(report).toContain('Used by v1 `index.html`');
  });

  it('every media path in portfolio.json exists under public/', () => {
    const data = PortfolioSchema.parse(
      JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')),
    );
    const missing = collectPublicPaths(data).filter((p) => !existsSync(`public${p}`));
    expect(missing).toEqual([]);
  });
});

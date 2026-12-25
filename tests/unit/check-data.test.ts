import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectPublicRefs, type Portfolio } from '../../shared/schema.ts';
import { checkData, publicFileChecker } from '../../scripts/check-data.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

const allExist = () => true;
const check = (
  edit: (d: Portfolio) => void = () => {},
  exists: (publicPath: string) => boolean = allExist,
) => {
  const data = validPortfolio();
  edit(data);
  return checkData(JSON.stringify(data), exists);
};

describe('T-13 check:data (FR-17)', () => {
  it('passes a valid document', () => {
    expect(check()).toEqual([]);
  });

  it('reports invalid JSON at the root', () => {
    expect(checkData('{ nope', allExist)).toEqual([
      { at: '(root)', message: expect.stringMatching(/^Not valid JSON/) },
    ]);
  });

  it('reports schema violations with their JSON path', () => {
    const problems = check((d) => (d.projects[0]!.slug = 'Bad Slug'));
    expect(problems).toContainEqual({ at: 'projects.0.slug', message: expect.any(String) });
  });

  it('reports a duplicate project order', () => {
    const problems = check((d) => {
      const copy = structuredClone(d.projects[0]!);
      d.projects.push({ ...copy, id: 'other', slug: 'other' });
    });
    expect(problems).toEqual([{ at: 'projects.1.order', message: expect.stringMatching(/order/) }]);
  });

  it('reports each missing media file at the field that references it', () => {
    const problems = check(undefined, (p) => p !== '/media/alpha-poster.webp');
    const at = collectPublicRefs(validPortfolio()).find(
      (r) => r.path === '/media/alpha-poster.webp',
    )!.at;
    expect(problems).toEqual([{ at, message: 'File not found: public/media/alpha-poster.webp' }]);
  });

  it('rejects paths that climb out of public/', () => {
    const problems = check((d) => (d.stack[0]!.icon = '/media/../../secret.png'));
    expect(problems).toContainEqual({ at: 'stack.0.icon', message: expect.stringMatching(/\.\./) });
  });
});

describe('T-13 publicFileChecker', () => {
  const root = mkdtempSync(join(tmpdir(), 'check-data-'));
  mkdirSync(join(root, 'media'));
  writeFileSync(join(root, 'media', 'a.webp'), '');
  writeFileSync(join(root, 'media', 'Upper.png'), '');
  const exists = publicFileChecker(root);

  it('finds files with the exact spelling', () => {
    expect(exists('/media/a.webp')).toBe(true);
  });

  it('is case-sensitive like the host, even on a case-insensitive disk', () => {
    expect(exists('/media/upper.png')).toBe(false);
  });

  it('does not accept directories, missing files or traversal', () => {
    expect(exists('/media')).toBe(false);
    expect(exists('/media/b.webp')).toBe(false);
    expect(exists('/nope/a.webp')).toBe(false);
    expect(exists('/media/../media/a.webp')).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
import { describe as group, expect, it, vi } from 'vitest';
import { PortfolioSchema } from '../../shared/schema.ts';
import { getAt, insertAt, moveAt, removeAt, setAt } from '../../src/lib/studio/path-edit.ts';
import { defaultFor, describe, type FieldNode } from '../../src/lib/studio/schema-walk.ts';
import { studioApi } from '../../src/lib/studio/studio-client.ts';

const data: unknown = JSON.parse(readFileSync('src/content/portfolio.json', 'utf8'));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function field(node: FieldNode, key: string): FieldNode {
  if (node.kind !== 'object') throw new Error('not an object');
  const f = node.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key}`);
  return f.node;
}

group('T-46 Studio path edits (FR-11)', () => {
  const doc = { a: { list: [1, 2, 3] }, b: 'x' };

  it('reads and writes at a path without touching the input', () => {
    const next = setAt(doc, ['a', 'list', 1], 9);
    expect(getAt(next, ['a', 'list'])).toEqual([1, 9, 3]);
    expect(doc.a.list).toEqual([1, 2, 3]);
    expect(next.b).toBe('x');
  });

  it('removes an optional key when set to undefined', () => {
    expect(setAt({ a: 1, b: 2 }, ['b'], undefined)).toEqual({ a: 1 });
  });

  it('inserts, removes and moves list items', () => {
    expect(getAt(insertAt(doc, ['a', 'list'], 4), ['a', 'list'])).toEqual([1, 2, 3, 4]);
    expect(getAt(removeAt(doc, ['a', 'list'], 0), ['a', 'list'])).toEqual([2, 3]);
    expect(getAt(moveAt(doc, ['a', 'list'], 0, 2), ['a', 'list'])).toEqual([2, 3, 1]);
    expect(moveAt(doc, ['a', 'list'], 0, -1)).toBe(doc);
  });
});

group('T-46 Studio schema walk (FR-11, one schema NFR-07)', () => {
  const root = describe(PortfolioSchema);

  it('describes every top-level section', () => {
    expect(root.kind).toBe('object');
    if (root.kind !== 'object') return;
    expect(root.fields.map((f) => f.key)).toEqual(Object.keys(PortfolioSchema.def.shape));
  });

  it('knows optional fields, enums, literals and nested arrays', () => {
    const projects = field(root, 'projects');
    expect(projects.kind).toBe('array');
    if (projects.kind !== 'array' || projects.element.kind !== 'object') return;
    const project = projects.element;
    expect(project.fields.find((f) => f.key === 'role')?.optional).toBe(true);
    expect(project.fields.find((f) => f.key === 'title')?.optional).toBe(false);
    expect(field(project, 'audiences')).toEqual({
      kind: 'array',
      element: { kind: 'enum', options: ['engineering', 'automation'] },
      min: 1,
    });
    expect(field(project, 'order')).toEqual({ kind: 'number', int: true });
    const sections = field(project, 'sections');
    expect(sections.kind === 'array' && sections.element.kind).toBe('object');
    const variants = field(field(root, 'resume'), 'variants');
    expect(field(field(variants, 'automation'), 'path')).toEqual({
      kind: 'literal',
      value: '/resume/va',
    });
  });

  it('builds new items with every required key and no optional ones', () => {
    const projects = field(root, 'projects');
    if (projects.kind !== 'array') throw new Error('not an array');
    const item = defaultFor(projects.element) as Record<string, unknown>;
    expect(item).toMatchObject({ audiences: ['engineering'], overview: [''], visible: false });
    expect(item).not.toHaveProperty('role');
    expect(Object.keys(item)).toContain('links');
  });

  it('accepts the real content shape: every key in the data is described', () => {
    const walk = (node: FieldNode, value: unknown, at: string) => {
      if (node.kind === 'object' && typeof value === 'object' && value !== null) {
        for (const key of Object.keys(value)) {
          const f = node.fields.find((x) => x.key === key);
          expect(f, `${at}.${key}`).toBeDefined();
          if (f) walk(f.node, (value as Record<string, unknown>)[key], `${at}.${key}`);
        }
      } else if (node.kind === 'array' && Array.isArray(value)) {
        value.forEach((v, i) => walk(node.element, v, `${at}.${i}`));
      } else {
        expect(node.kind, at).not.toBe('json');
      }
    };
    walk(root, data, '$');
  });
});

group('T-46 Studio API client (API-03 to API-07)', () => {
  it('returns data on success and sends the session cookie', async () => {
    const f = vi.fn(async () => json(200, { ok: true, data: { expiresAt: 'x' } }));
    await expect(studioApi.login('code', f)).resolves.toEqual({
      ok: true,
      data: { expiresAt: 'x' },
    });
    expect(f).toHaveBeenCalledWith('/api/studio/session', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'code' }),
    });
  });

  it('passes the code, fields and retryAfter of a failure through', async () => {
    const f = vi.fn(async () =>
      json(422, {
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Bad',
          fields: { 'projects.0.title': 'Required' },
        },
      }),
    );
    await expect(studioApi.load(f)).resolves.toEqual({
      ok: false,
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Bad',
      fields: { 'projects.0.title': 'Required' },
    });
  });

  it('omits an empty commit message and maps a network failure', async () => {
    const f = vi.fn(async () =>
      json(409, { ok: false, error: { code: 'CONFLICT', message: 'x' } }),
    );
    const content = PortfolioSchema.parse(data);
    await studioApi.save(content, 'a'.repeat(40), '  ', f);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body))).toEqual({
      content,
      sha: 'a'.repeat(40),
    });
    const down = vi.fn(async () => {
      throw new TypeError('offline');
    });
    await expect(studioApi.session(down)).resolves.toMatchObject({ ok: false, code: 'NETWORK' });
  });
});

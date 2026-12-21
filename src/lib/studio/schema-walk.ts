/**
 * T-46: read the shared Zod schema as a form description, so Studio edits
 * every field the schema has (optional ones included) without a hand-written
 * form per section, and builds empty items that match the schema's shape.
 *
 * Reads Zod 4's public `def` objects. If the schema gains a construct this
 * does not know, it becomes a raw JSON field instead of being dropped.
 */
export type FieldNode =
  | { kind: 'object'; fields: { key: string; node: FieldNode; optional: boolean }[] }
  | { kind: 'array'; element: FieldNode; min: number }
  | { kind: 'string'; format?: string }
  | { kind: 'number'; int: boolean }
  | { kind: 'boolean' }
  | { kind: 'enum'; options: string[] }
  | { kind: 'literal'; value: unknown }
  | { kind: 'json' };

interface Def {
  type: string;
  [key: string]: unknown;
}

interface SchemaLike {
  def: Def;
  options?: unknown;
  format?: unknown;
  minValue?: unknown;
}

const isSchema = (v: unknown): v is SchemaLike =>
  typeof v === 'object' && v !== null && 'def' in v && typeof (v as SchemaLike).def === 'object';

/** Strip wrappers that do not change the editable shape. Returns the inner schema and whether it was optional. */
function unwrap(s: SchemaLike): { inner: SchemaLike; optional: boolean } {
  let cur = s;
  let optional = false;
  for (;;) {
    const d = cur.def;
    const next =
      d.type === 'optional' ||
      d.type === 'nullable' ||
      d.type === 'default' ||
      d.type === 'readonly'
        ? d['innerType']
        : d.type === 'pipe'
          ? d['in']
          : undefined;
    if (d.type === 'optional') optional = true;
    if (!isSchema(next)) return { inner: cur, optional };
    cur = next;
  }
}

function minLength(def: Def): number {
  const checks = Array.isArray(def['checks']) ? def['checks'] : [];
  for (const c of checks) {
    const cd = (c as { _zod?: { def?: { check?: string; minimum?: number } } })._zod?.def;
    if (cd?.check === 'min_length' && typeof cd.minimum === 'number') return cd.minimum;
  }
  return 0;
}

export function describe(schema: unknown): FieldNode {
  if (!isSchema(schema)) return { kind: 'json' };
  const { inner } = unwrap(schema);
  const d = inner.def;
  switch (d.type) {
    case 'object': {
      const shape = (d['shape'] ?? {}) as Record<string, unknown>;
      return {
        kind: 'object',
        fields: Object.entries(shape).map(([key, child]) => ({
          key,
          node: describe(child),
          optional: isSchema(child) && unwrap(child).optional,
        })),
      };
    }
    case 'array':
      return { kind: 'array', element: describe(d['element']), min: minLength(d) };
    case 'string':
      return typeof inner.format === 'string' && inner.format !== ''
        ? { kind: 'string', format: inner.format }
        : { kind: 'string' };
    case 'number':
      return { kind: 'number', int: inner.format === 'safeint' || inner.format === 'int32' };
    case 'boolean':
      return { kind: 'boolean' };
    case 'enum':
      return { kind: 'enum', options: Object.keys((d['entries'] ?? {}) as object) };
    case 'union': {
      // e.g. Href: anchor | site path | https URL. All strings → one text field.
      const options = (Array.isArray(d['options']) ? d['options'] : []).map(describe);
      return options.length > 0 && options.every((o) => o.kind === 'string')
        ? { kind: 'string' }
        : { kind: 'json' };
    }
    case 'literal': {
      const values = Array.isArray(d['values']) ? d['values'] : [];
      return { kind: 'literal', value: values[0] };
    }
    default:
      return { kind: 'json' };
  }
}

/** An empty value of this shape: what "Add" inserts. Optional fields are left out. */
export function defaultFor(node: FieldNode): unknown {
  switch (node.kind) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const f of node.fields) if (!f.optional) out[f.key] = defaultFor(f.node);
      return out;
    }
    case 'array':
      return Array.from({ length: node.min }, () => defaultFor(node.element));
    case 'string':
      return '';
    case 'number':
      return 1;
    case 'boolean':
      return false;
    case 'enum':
      return node.options[0] ?? '';
    case 'literal':
      return node.value;
    case 'json':
      return null;
  }
}

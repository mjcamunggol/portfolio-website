/**
 * T-46: immutable edits at a path inside the content document. Every helper
 * returns a new root and leaves the input untouched, so Studio can compare
 * against the loaded copy to know what changed.
 */
export type Path = readonly (string | number)[];

type Container = Record<string, unknown> | unknown[];

const isContainer = (v: unknown): v is Container => typeof v === 'object' && v !== null;

export function getAt(root: unknown, path: Path): unknown {
  let cur: unknown = root;
  for (const key of path) {
    if (!isContainer(cur)) return undefined;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}

function copy(v: Container): Container {
  return Array.isArray(v) ? [...v] : { ...v };
}

/** Set `value` at `path`; `undefined` removes an object key (an unset optional field). */
export function setAt<T>(root: T, path: Path, value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path as [string | number, ...(string | number)[]];
  const base: Container = isContainer(root) ? copy(root) : typeof head === 'number' ? [] : {};
  const child = (base as Record<string | number, unknown>)[head];
  const next = rest.length === 0 ? value : setAt(child, rest, value);
  if (next === undefined && !Array.isArray(base)) {
    // An unset optional field: drop the key rather than store `undefined`.
    return Object.fromEntries(Object.entries(base).filter(([k]) => k !== String(head))) as T;
  }
  (base as Record<string | number, unknown>)[head] = next;
  return base as T;
}

export function removeAt<T>(root: T, path: Path, index: number): T {
  const list = getAt(root, path);
  if (!Array.isArray(list)) return root;
  return setAt(
    root,
    path,
    list.filter((_, i) => i !== index),
  );
}

export function moveAt<T>(root: T, path: Path, from: number, to: number): T {
  const list = getAt(root, path);
  if (!Array.isArray(list) || to < 0 || to >= list.length || from === to) return root;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return setAt(root, path, next);
}

export function insertAt<T>(root: T, path: Path, item: unknown): T {
  const list = getAt(root, path);
  return setAt(root, path, [...(Array.isArray(list) ? list : []), item]);
}

/** "projects.0.title" form, as the API's `fields` and `formatIssues` use. */
export const pathKey = (path: Path): string => path.map(String).join('.');

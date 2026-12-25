/**
 * T-43 / FR-04: the project filter state and its URL form (`?category=`,
 * `?audience=`). Pure, so the island and the tests share it. A missing or
 * unknown value means "all": a stale or hand-edited link never empties the list.
 */
// Zod-free import: this module ships in the filter island's bundle.
import { AUDIENCES, type AudienceName as Audience } from '../../shared/audiences.ts';

export interface FilterState {
  category: string | null;
  audience: Audience | null;
}

const isAudience = (v: string | null): v is Audience =>
  v !== null && (AUDIENCES as readonly string[]).includes(v);

export function parseFilter(search: string, categories: readonly string[]): FilterState {
  const params = new URLSearchParams(search);
  const category = params.get('category');
  const audience = params.get('audience');
  return {
    category: category !== null && categories.includes(category) ? category : null,
    audience: isAudience(audience) ? audience : null,
  };
}

/** The search string for `state`, keeping unrelated parameters. "" when nothing is left. */
export function filterSearch(search: string, state: FilterState): string {
  const params = new URLSearchParams(search);
  params.delete('category');
  params.delete('audience');
  if (state.category !== null) params.set('category', state.category);
  if (state.audience !== null) params.set('audience', state.audience);
  const out = params.toString();
  return out === '' ? '' : `?${out}`;
}

export function matchesFilter(
  item: { category: string; audiences: readonly string[] },
  state: FilterState,
): boolean {
  return (
    (state.category === null || item.category === state.category) &&
    (state.audience === null || item.audiences.includes(state.audience))
  );
}

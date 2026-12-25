/**
 * T-43 / FR-04: filters for the project index. The server renders the full
 * list (it works without JS); this island hides the rows that do not match and
 * keeps `?category=` / `?audience=` in the URL, so a filtered view can be
 * shared and the back button works. Radio groups: keyboard support is native.
 */
import { useEffect, useState } from 'preact/hooks';
import type { AudienceName as Audience } from '../../shared/audiences.ts';
import {
  filterSearch,
  matchesFilter,
  parseFilter,
  type FilterState,
} from '../lib/project-filters.ts';
import './ProjectFilters.css';

interface Props {
  categories: string[];
  /** Selector for the server-rendered list whose `li > [data-project]` rows are filtered. */
  listSelector: string;
}

const LINES: { value: Audience | null; label: string }[] = [
  { value: null, label: 'All lines' },
  { value: 'engineering', label: 'Engineering' },
  { value: 'automation', label: 'Automation' },
];

interface Row {
  li: HTMLElement;
  category: string;
  audiences: string[];
}

function readRows(selector: string): Row[] {
  const rows: Row[] = [];
  document.querySelectorAll<HTMLElement>(`${selector} > li`).forEach((li) => {
    const article = li.querySelector<HTMLElement>('[data-project]');
    if (!article) return;
    rows.push({
      li,
      category: article.dataset['category'] ?? '',
      audiences: (article.dataset['audiences'] ?? '').split(' ').filter(Boolean),
    });
  });
  return rows;
}

export default function ProjectFilters({ categories, listSelector }: Props) {
  // The rows and the URL exist only in the browser: render nothing at build
  // time (the full list already works without JS) and the controls once mounted.
  const [rows, setRows] = useState<Row[] | null>(null);
  const [state, setState] = useState<FilterState>({ category: null, audience: null });

  useEffect(() => {
    setRows(readRows(listSelector));
    setState(parseFilter(window.location.search, categories));
    // Back/forward restore the filter from the URL.
    const onPop = () => setState(parseFilter(window.location.search, categories));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [categories, listSelector]);

  // Apply the filter to the server-rendered rows.
  useEffect(() => {
    for (const r of rows ?? []) r.li.hidden = !matchesFilter(r, state);
  }, [rows, state]);

  if (rows === null) return <div class="filters-pending" />;
  const shown = rows.filter((r) => matchesFilter(r, state)).length;

  const update = (next: FilterState) => {
    setState(next);
    const search = filterSearch(window.location.search, next);
    window.history.pushState(
      null,
      '',
      `${window.location.pathname}${search}${window.location.hash}`,
    );
  };

  const reset = () => update({ category: null, audience: null });
  const filtered = state.category !== null || state.audience !== null;

  return (
    <div class="filters">
      <fieldset>
        <legend class="col-label">Line</legend>
        <div class="options">
          {LINES.map((l) => (
            <label class="option" data-line={l.value ?? 'all'} key={l.label}>
              <input
                type="radio"
                name="audience"
                checked={state.audience === l.value}
                onChange={() => update({ ...state, audience: l.value })}
              />
              <span>{l.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend class="col-label">Category</legend>
        <div class="options">
          <label class="option">
            <input
              type="radio"
              name="category"
              checked={state.category === null}
              onChange={() => update({ ...state, category: null })}
            />
            <span>All categories</span>
          </label>
          {categories.map((c) => (
            <label class="option" key={c}>
              <input
                type="radio"
                name="category"
                checked={state.category === c}
                onChange={() => update({ ...state, category: c })}
              />
              <span>{c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div class="result">
        <p role="status" aria-live="polite" data-filter-status>
          {shown === 0
            ? 'No projects match these filters.'
            : `Showing ${shown} of ${rows.length} projects`}
        </p>
        {filtered && (
          <button type="button" class="btn" onClick={reset}>
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}

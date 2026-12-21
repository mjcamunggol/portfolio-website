import { describe, expect, it } from 'vitest';
import {
  filterSearch,
  matchesFilter,
  parseFilter,
  type FilterState,
} from '../../src/lib/project-filters.ts';

const CATEGORIES = ['Web & Cloud', 'AI & Automation'];

describe('T-43 project filters (FR-04)', () => {
  describe('parseFilter', () => {
    it('reads a known category and audience', () => {
      expect(parseFilter('?category=Web+%26+Cloud&audience=automation', CATEGORIES)).toEqual({
        category: 'Web & Cloud',
        audience: 'automation',
      });
    });

    it('treats a missing or unknown value as "all"', () => {
      expect(parseFilter('', CATEGORIES)).toEqual({ category: null, audience: null });
      expect(parseFilter('?category=Nothing&audience=sales', CATEGORIES)).toEqual({
        category: null,
        audience: null,
      });
    });
  });

  describe('filterSearch', () => {
    it('writes only the set filters, keeping other parameters', () => {
      const state: FilterState = { category: 'Web & Cloud', audience: null };
      expect(filterSearch('?ref=cv', state)).toBe('?ref=cv&category=Web+%26+Cloud');
    });

    it('drops the parameters when both are "all"', () => {
      expect(
        filterSearch('?category=x&audience=engineering', { category: null, audience: null }),
      ).toBe('');
    });

    it('round-trips through parseFilter', () => {
      const state: FilterState = { category: 'AI & Automation', audience: 'engineering' };
      expect(parseFilter(filterSearch('', state), CATEGORIES)).toEqual(state);
    });
  });

  describe('matchesFilter', () => {
    const item = { category: 'Web & Cloud', audiences: ['engineering', 'automation'] as const };

    it('matches everything with no filter', () => {
      expect(matchesFilter(item, { category: null, audience: null })).toBe(true);
    });

    it('needs both the category and the audience to match', () => {
      expect(matchesFilter(item, { category: 'Web & Cloud', audience: 'automation' })).toBe(true);
      expect(matchesFilter(item, { category: 'AI & Automation', audience: null })).toBe(false);
      expect(
        matchesFilter(
          { category: 'Web & Cloud', audiences: ['engineering'] },
          {
            category: null,
            audience: 'automation',
          },
        ),
      ).toBe(false);
    });
  });
});

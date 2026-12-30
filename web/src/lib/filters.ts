import type { Item } from "@/lib/items";

/** The item fields the sidebar filters by, in display order. */
export const FACETS = [
  { key: "type", label: "Type" },
  { key: "category", label: "Categories" },
  { key: "source", label: "Sources" },
] as const;

export type FacetKey = (typeof FACETS)[number]["key"];

/** The selected values of each facet. */
export type Selection = Record<FacetKey, string[]>;

export type FacetOption = { value: string; count: number };

/** Just what filtering needs. */
export type FilterItem = { key: string; type: string; source: string; category: string[] };

export function toFilterItem(item: Item): FilterItem {
  return { key: item.id, type: item.source.type, source: item.source.title, category: item.source.categories };
}

function facetValues(item: FilterItem, facet: FacetKey): string[] {
  const value = item[facet];
  return Array.isArray(value) ? value : [value];
}

/**
 * Each facet's values across all the items, alphabetically. A value's count is how many items
 * it matches given the other facets' selections; its own facet's are ORed, so they don't narrow it.
 */
export function collectFacets(items: FilterItem[], selection: Selection): Record<FacetKey, FacetOption[]> {
  return Object.fromEntries(
    FACETS.map(({ key }) => {
      const others = { ...selection, [key]: [] };
      const counts = new Map<string, number>();
      for (const item of items) {
        const hit = matches(item, others) ? 1 : 0;
        for (const value of new Set(facetValues(item, key))) counts.set(value, (counts.get(value) ?? 0) + hit);
      }
      const options = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([value, count]) => ({ value, count }));
      return [key, options];
    }),
  ) as Record<FacetKey, FacetOption[]>;
}

/** Within a facet any selected value matches; every facet with a selection must match. */
export function matches(item: FilterItem, selection: Selection): boolean {
  return FACETS.every(({ key }) => {
    const selected = selection[key];
    return !selected.length || facetValues(item, key).some((value) => selected.includes(value));
  });
}

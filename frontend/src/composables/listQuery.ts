import type { LocationQuery } from 'vue-router';

/** Search conditions, page and sort live in the URL so refresh, back/forward and shared links keep the list. */
export type SortOrder = 'asc' | 'desc';

export function queryText(query: LocationQuery, key: string, max = 200): string {
  const value = query[key];
  return typeof value === 'string' ? value.slice(0, max) : '';
}

export function queryPage(query: LocationQuery): number {
  const value = Number(query.page);
  return Number.isInteger(value) && value >= 1 && value <= 100000 ? value : 1;
}

export function queryOrder(query: LocationQuery): SortOrder {
  return query.order === 'desc' ? 'desc' : 'asc';
}

/** True when both describe the same list state (empty values and key order ignored). */
export function sameQuery(a: Record<string, string | undefined>, b: LocationQuery): boolean {
  const normal = (q: Record<string, unknown>) =>
    JSON.stringify(
      Object.entries(q)
        .filter(([, v]) => typeof v === 'string' && v !== '')
        .sort(([x], [y]) => x.localeCompare(y))
    );
  return normal(a) === normal(b as Record<string, unknown>);
}

/** Element Plus table sort order names. */
export function tableOrder(order: SortOrder): 'ascending' | 'descending' {
  return order === 'desc' ? 'descending' : 'ascending';
}

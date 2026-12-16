/**
 * Cursor pagination. Verified: items + optional `nextCursor` (opaque "v2.…" string); the LAST page has no `nextCursor`
 * (company.getCompanies perPage=100 -> 10 items, no cursor; party list for Egypt -> 23 items, no cursor).
 * A walk is COMPLETE only when a page arrives without a cursor. Everything else is reported as not complete, together with the items gathered so far:
 * a partial list must never be used as proof that somebody is absent.
 */
import type { Fetched } from '@aon/core';

export interface Page<T> { items: T[]; nextCursor: string | null }

export interface PagedResult<T> {
  /** `ok` ONLY when complete. Otherwise the reason (error / rate_limited / incomplete). */
  result: Fetched<T[]>;
  /** Everything fetched before stopping (safe for "who do we know about", never for "who is missing"). */
  items: T[];
  complete: boolean;
  pages: number;
}

export interface PaginateOptions<T> {
  maxPages?: number;
  /** De-duplicate by key (cursor pages can overlap when data changes between requests). */
  keyOf?: (item: T) => string;
}

export async function paginate<T>(fetchPage: (cursor: string | undefined) => Promise<Fetched<Page<T>>>, opts: PaginateOptions<T> = {}): Promise<PagedResult<T>> {
  const maxPages = opts.maxPages ?? 100;
  const items: T[] = [];
  const seenKeys = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;
  const stop = (result: Fetched<T[]>): PagedResult<T> => ({ result, items, complete: false, pages });
  for (;;) {
    if (pages >= maxPages) return stop({ status: 'incomplete', missing: [`max_pages_${maxPages}_reached`] });
    const r = await fetchPage(cursor);
    pages++;
    if (r.status !== 'ok') {
      if (r.status === 'not_found') return stop({ status: 'incomplete', missing: [`page_${pages}_not_found`] });
      return stop(r);
    }
    for (const it of r.data.items) {
      if (opts.keyOf) { const k = opts.keyOf(it); if (seenKeys.has(k)) continue; seenKeys.add(k); }
      items.push(it);
    }
    const next = r.data.nextCursor;
    if (next === null) return { result: { status: 'ok', data: items }, items, complete: true, pages };
    if (seenCursors.has(next) || next === cursor) return stop({ status: 'incomplete', missing: ['cursor_loop_detected'] });
    seenCursors.add(next);
    cursor = next;
  }
}

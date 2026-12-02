import { FetchResult } from './evidence.js';
import { cursorPageSchema } from './schemas.js';
import { z } from 'zod';

export type PageFetcher = (cursor: string | undefined) => Promise<FetchResult<unknown>>;
export interface PageCollection<T> { status: 'complete'; items: T[]; pages: number }
export interface IncompleteCollection { status: 'incomplete'; items: unknown[]; pages: number; reason: string }

/** Collects cursor pages fail-closed; duplicates/cycles or malformed pages cannot prove absence. */
export async function collectCursorPages<T>(fetchPage: PageFetcher, itemSchema: z.ZodType<T>, idOf: (item: T) => string, options: { maxPages?: number; maxItems?: number; missingCursorIsTerminal?: boolean } = {}): Promise<PageCollection<T> | IncompleteCollection> {
  const maxPages = options.maxPages ?? 500;
  const maxItems = options.maxItems ?? 100_000;
  const cursors = new Set<string>();
  const ids = new Set<string>();
  const items: T[] = [];
  let cursor: string | undefined;
  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
    let response: FetchResult<unknown>;
    try { response = await fetchPage(cursor); }
    catch { return { status: 'incomplete', items, pages: pageNumber - 1, reason: `page_${pageNumber}_fetch_failed` }; }
    if (response.status !== 'ok') return { status: 'incomplete', items, pages: pageNumber - 1, reason: `page_${pageNumber}_${response.status}` };
    const parsed = cursorPageSchema.safeParse(response.data);
    if (!parsed.success) return { status: 'incomplete', items, pages: pageNumber - 1, reason: `page_${pageNumber}_invalid_shape` };
    const pageItems: T[] = [];
    for (const rawItem of parsed.data.items) {
      const itemResult = itemSchema.safeParse(rawItem);
      if (!itemResult.success) return { status: 'incomplete', items, pages: pageNumber, reason: `page_${pageNumber}_invalid_item` };
      pageItems.push(itemResult.data);
    }
    if (pageItems.length === 0 && parsed.data.nextCursor) return { status: 'incomplete', items, pages: pageNumber, reason: 'empty_page_with_cursor' };
    for (const item of pageItems) {
      let id: string;
      try { id = idOf(item); } catch { return { status: 'incomplete', items, pages: pageNumber, reason: 'item_id_invalid' }; }
      if (!id || ids.has(id)) return { status: 'incomplete', items, pages: pageNumber, reason: 'duplicate_or_invalid_item_id' };
      ids.add(id); items.push(item);
      if (items.length > maxItems) return { status: 'incomplete', items, pages: pageNumber, reason: 'maximum_items_exceeded' };
    }
    const next = parsed.data.nextCursor;
    if (!Object.hasOwn(parsed.data, 'nextCursor')) {
      if (options.missingCursorIsTerminal) return { status: 'complete', items, pages: pageNumber };
      return { status: 'incomplete', items, pages: pageNumber, reason: 'missing_next_cursor' };
    }
    if (next == null || next === '') return { status: 'complete', items, pages: pageNumber };
    if (cursors.has(next)) return { status: 'incomplete', items, pages: pageNumber, reason: 'cursor_loop' };
    cursors.add(next); cursor = next;
  }
  return { status: 'incomplete', items, pages: maxPages, reason: 'maximum_pages_exceeded' };
}

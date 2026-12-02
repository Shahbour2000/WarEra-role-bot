import { describe, expect, it } from 'vitest';
import { decideMembership, readEvidence } from '../src/api/evidence.js';
import { collectCursorPages } from '../src/api/pagination.js';
import { z } from 'zod';

describe('evidence normalization', () => {
  it('preserves missing, null and invalid as distinct states', () => {
    const parseString = (v: unknown) => typeof v === 'string' ? v : undefined;
    expect(readEvidence({}, 'x', parseString)).toEqual({ state: 'missing' });
    expect(readEvidence({ x: null }, 'x', parseString)).toEqual({ state: 'null' });
    expect(readEvidence({ x: 2 }, 'x', parseString)).toEqual({ state: 'invalid', receivedType: 'number' });
    expect(readEvidence({ x: 'a' }, 'x', parseString)).toEqual({ state: 'present', value: 'a' });
  });
  it('never turns incomplete or unknown evidence into an ineligible result', () => {
    expect(decideMembership({ state: 'missing' }, 'p1', true)).toBe('unknown');
    expect(decideMembership({ state: 'present', value: ['p2'] }, 'p1', false)).toBe('unknown');
    expect(decideMembership({ state: 'present', value: ['p2'] }, 'p1', true)).toBe('not_qualifies');
  });
});

describe('cursor pagination', () => {
  it('collects pages only when the cursor reaches a terminal page', async () => {
    const pages = [
      { status: 'ok' as const, data: { items: [{ _id: '1' }], nextCursor: 'c1' }, complete: true as const },
      { status: 'ok' as const, data: { items: [{ _id: '2' }], nextCursor: null }, complete: true as const },
    ];
    const result = await collectCursorPages(async () => pages.shift()!, z.object({ _id: z.string() }), x => x._id);
    expect(result).toEqual({ status: 'complete', items: [{ _id: '1' }, { _id: '2' }], pages: 2 });
  });
  it('marks failed, malformed, empty-continuing, looping and duplicate pages incomplete', async () => {
    const item = z.object({ _id: z.string() });
    const malformed = await collectCursorPages(async () => ({ status: 'ok', data: { nope: true }, complete: true }), item, x => x._id);
    expect(malformed).toMatchObject({ status: 'incomplete', reason: 'page_1_invalid_shape' });
    const failed = await collectCursorPages(async () => ({ status: 'error', message: 'offline' }), item, x => x._id);
    expect(failed).toMatchObject({ status: 'incomplete', reason: 'page_1_error' });
    const thrown = await collectCursorPages(async () => { throw new Error('offline'); }, item, x => x._id);
    expect(thrown).toMatchObject({ status: 'incomplete', reason: 'page_1_fetch_failed' });
    const emptyNext = await collectCursorPages(async () => ({ status: 'ok', data: { items: [], nextCursor: 'c' }, complete: true }), item, x => x._id);
    expect(emptyNext).toMatchObject({ status: 'incomplete', reason: 'empty_page_with_cursor' });
    const missingCursor = await collectCursorPages(async () => ({ status: 'ok', data: { items: [] }, complete: true }), item, x => x._id);
    expect(missingCursor).toMatchObject({ status: 'incomplete', reason: 'missing_next_cursor' });
    let loopPage = 0;
    const loop = await collectCursorPages(async () => ({ status: 'ok', data: { items: [{ _id: String(++loopPage) }], nextCursor: 'c' }, complete: true }), item, x => x._id);
    expect(loop).toMatchObject({ status: 'incomplete', reason: 'cursor_loop' });
    const duplicate = await collectCursorPages(async () => ({ status: 'ok', data: { items: [{ _id: 'x' }, { _id: 'x' }] }, complete: true }), item, x => x._id);
    expect(duplicate).toMatchObject({ status: 'incomplete', reason: 'duplicate_or_invalid_item_id' });
    const invalidItem = await collectCursorPages(async () => ({ status: 'ok', data: { items: [{ wrong: 'x' }], nextCursor: null }, complete: true }), item, x => x._id);
    expect(invalidItem).toMatchObject({ status: 'incomplete', reason: 'page_1_invalid_item' });
  });
});

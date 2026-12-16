import { describe, expect, it } from 'vitest';
import type { Fetched } from '@aon/core';
import { paginate } from '../src/pagination.js';
import type { Page } from '../src/pagination.js';
import { mapCitizenPage, mapIdPage } from '../src/mappers.js';
import { fixture } from './helpers.js';

const page = <T>(items: T[], nextCursor: string | null): Fetched<Page<T>> => ({ status: 'ok', data: { items, nextCursor } });

describe('paginate', () => {
  it('follows cursors until a page without one, and only then is complete', async () => {
    const pages = [page([1, 2], 'c1'), page([3], 'c2'), page([4], null)]; const cursors: Array<string | undefined> = []; let i = 0;
    const r = await paginate(async (c) => { cursors.push(c); return pages[i++] as Fetched<Page<number>>; });
    expect(r.complete).toBe(true); expect(r.result).toEqual({ status: 'ok', data: [1, 2, 3, 4] }); expect(cursors).toEqual([undefined, 'c1', 'c2']); expect(r.pages).toBe(3);
  });
  it('an error on a later page => NOT complete, status carries the cause, partial items kept separately', async () => {
    let i = 0; const r = await paginate<number>(async () => (i++ === 0 ? page([1, 2], 'c1') : { status: 'error', message: 'http_503' }));
    expect(r.complete).toBe(false); expect(r.result).toEqual({ status: 'error', message: 'http_503' }); expect(r.items).toEqual([1, 2]);
  });
  it('rate_limited mid-walk is propagated as rate_limited', async () => {
    let i = 0; const r = await paginate<number>(async () => (i++ === 0 ? page([1], 'c1') : { status: 'rate_limited', retryAfterMs: 5 }));
    expect(r.result).toEqual({ status: 'rate_limited', retryAfterMs: 5 }); expect(r.complete).toBe(false);
  });
  it('a page that is not_found mid-walk is incomplete, never "the list ended"', async () => {
    let i = 0; const r = await paginate<number>(async () => (i++ === 0 ? page([1], 'c1') : { status: 'not_found' })); expect(r.result.status).toBe('incomplete');
  });
  it('detects a cursor loop and a repeated cursor', async () => {
    const r = await paginate<number>(async () => page([1], 'same')); expect(r.result).toEqual({ status: 'incomplete', missing: ['cursor_loop_detected'] });
  });
  it('stops at maxPages as incomplete', async () => {
    let n = 0; const r = await paginate<number>(async () => page([n], `c${++n}`), { maxPages: 3 });
    expect(r.result).toEqual({ status: 'incomplete', missing: ['max_pages_3_reached'] }); expect(r.pages).toBe(3);
  });
  it('de-duplicates overlapping pages by key', async () => {
    let i = 0; const r = await paginate(async () => (i++ === 0 ? page([{ id: 'a' }, { id: 'b' }], 'c') : page([{ id: 'b' }, { id: 'c' }], null)), { keyOf: (x) => x.id });
    expect(r.items.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('an empty first page without cursor is a complete empty list (verified: unknown user -> items [])', async () => {
    const r = await paginate<number>(async () => page([], null)); expect(r).toMatchObject({ complete: true, result: { status: 'ok', data: [] } });
  });
});

describe('pagination over REAL fixtures', () => {
  it('company list perPage=3 (fixture 020) has a cursor => the walk is NOT complete after page 1', async () => {
    const m = mapIdPage(fixture('020').response.body && (fixture('020').response.body as any).result.data);
    expect(m.status).toBe('ok'); if (m.status === 'ok') { expect(m.data.items.length).toBe(3); expect(m.data.nextCursor).toMatch(/^v2\./); }
  });
  it('company list perPage=100 (fixture 021) has no cursor => complete, 10 ids', async () => {
    const r = await paginate(async () => mapIdPage((fixture('021').response.body as any).result.data));
    expect(r.complete).toBe(true); expect(r.items.length).toBe(10);
  });
  it('citizens p001 -> p002 (fixtures 023/024) are 100 each and chain by cursor', async () => {
    const p1 = (fixture('023').response.body as any).result.data; const p2 = (fixture('024').response.body as any).result.data; let i = 0;
    const r = await paginate(async () => mapCitizenPage([p1, { ...p2, nextCursor: undefined }][i++]), { maxPages: 5, keyOf: (c) => c.id });
    expect(r.complete).toBe(true); expect(r.items.length).toBe(200);
  });
});

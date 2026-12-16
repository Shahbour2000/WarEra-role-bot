import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export interface Fixture { proc: string; label: string; request: { path: string; input: unknown }; response: { status: number; headers: Record<string, string>; body: unknown } }
export const fixture = (prefix: string): Fixture => {
  const name = readdirSyncCached().find((f) => f.startsWith(prefix));
  if (!name) throw new Error(`no fixture ${prefix}`);
  return JSON.parse(readFileSync(join(dir, name), 'utf8')) as Fixture;
};
export const json = <T = any>(name: string): T => JSON.parse(readFileSync(join(dir, name), 'utf8')) as T;
import { readdirSync } from 'node:fs';
let names: string[] | undefined;
function readdirSyncCached(): string[] { return (names ??= readdirSync(dir)); }

/** A Response exactly as the real API answered (status + ratelimit headers + JSON body). */
export function replay(f: Fixture): Response {
  return new Response(JSON.stringify(f.response.body), { status: f.response.status, headers: { 'content-type': 'application/json', ...f.response.headers } });
}
export const body = (data: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
export const ok = (data: unknown): { result: { data: unknown } } => ({ result: { data } });
export const trpcError = (httpStatus: number, code: string, message: string, path = 'x.y') => ({ error: { message, code: -32000, data: { code, httpStatus, path } } });

/** Controllable clock: sleeping advances time, so limiter/backoff tests run instantly and deterministically. */
export function fakeClock(start = 1_000_000) {
  const c = { t: start, sleeps: [] as number[] };
  return { c, now: () => c.t, sleep: async (ms: number) => { c.sleeps.push(ms); c.t += ms; } };
}

export interface Call { url: string }
/** Scripted fetch: queue of responders (Response | Error | fn). Records every URL. */
export function scriptedFetch(script: Array<Response | Error | ((url: string) => Response | Promise<Response>)>, repeatLast = false) {
  const calls: Call[] = []; let i = 0;
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); calls.push({ url });
    let step = script[Math.min(i, script.length - 1)]; if (i >= script.length && !repeatLast) throw new Error(`unexpected extra request #${i + 1}: ${url}`);
    i++;
    if (step instanceof Error) throw step;
    if (typeof step === 'function') step = await step(url);
    if (init?.signal) { /* allow hanging responders to observe abort */ }
    return (step as Response).clone();
  }) as typeof fetch;
  return { fn, calls };
}

// ---------------------------------------------------------------------------------------------------------------- tiny tRPC server for integration tests
export type Handler = (input: any, proc: string) => unknown | Response;
export function server(handlers: Record<string, Handler>) {
  const log: Array<{ procs: string[]; inputs: any[]; at: number }> = []; let clock: () => number = () => 0;
  const fn = (async (input: string | URL | Request) => {
    const u = new URL(String(input)); const procs = decodeURIComponent(u.pathname.replace(/^\/trpc\//, '')).split(','); const raw = JSON.parse(u.searchParams.get('input') ?? '{}');
    const isBatch = u.searchParams.get('batch') === '1'; const inputs = isBatch ? procs.map((_, i) => raw[String(i)]) : [raw];
    log.push({ procs, inputs, at: clock() });
    const run = (p: string, i: any) => { const h = handlers[p]; if (!h) return trpcError(404, 'NOT_FOUND', `No procedure found on path "${p}"`, p); return h(i, p); };
    if (!isBatch) { const r = run(procs[0] as string, inputs[0]); return r instanceof Response ? r : body(r, (r as any)?.error ? (r as any).error.data.httpStatus : 200); }
    const items = procs.map((p, i) => run(p, inputs[i]));
    return body(items, items.some((x: any) => x?.error) ? 207 : 200);
  }) as typeof fetch;
  return { fn, log, setClock: (n: () => number) => { clock = n; } };
}
export const ID = (n: number): string => n.toString(16).padStart(24, '0');

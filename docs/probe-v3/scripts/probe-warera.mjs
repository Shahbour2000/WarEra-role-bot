#!/usr/bin/env node
/**
 * WarEra API probe v2 — READ-ONLY. Node >= 20 (tested design target: Node 24 on Windows). No dependencies.
 *
 * What it does (nothing is assumed, everything is recorded as observed):
 *   1. Transport matrix: GET/POST x plain/{"json":..}-wrapped x single/batch on one cheap procedure, and checks the server really used the input.
 *   2. Error formats (non-existent id, malformed id, missing input, unknown procedure).
 *   3. Country, government, user, company (FULL cursor pagination), party, military unit, rankings, search, citizens.
 *   4. Evidence for: company ownership/name fields, damage fields, and the earlier M1 findings
 *      (mu.getById.user = MU owner, party.getById.members[] = party members, inactive ids are NOT proof of leaving).
 *   5. Writes sanitized fixtures + analysis.json + REPORT.md. It never writes request headers, your API key, cookies or tokens.
 *
 * Usage:   node probe-warera.mjs [--out DIR] [--delay MS] [--max-requests N] [--key-compare] [--full-citizens] [--skip-extras]
 * Auth:    optional env var WARERA_API_KEY (never a CLI argument, never written to disk). Anonymous is tried first.
 * Safety:  sequential requests, >= --delay ms apart (default 1200), honours Retry-After on 429, hard request budget (default 300).
 */
import { mkdir, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const VERSION = '2.0.0';
const argv = process.argv.slice(2);
const kv = {}; const flags = new Set();
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]; if (!a.startsWith('--')) continue;
  const k = a.slice(2); const nx = argv[i + 1];
  if (nx !== undefined && !nx.startsWith('--')) { kv[k] = nx; i++; } else flags.add(k);
}
if (flags.has('help') || flags.has('h')) {
  console.log('node probe-warera.mjs [--out DIR] [--delay MS] [--max-requests N] [--key-compare] [--full-citizens] [--skip-extras]\nOptional env: WARERA_API_KEY');
  process.exit(0);
}
const num = (v, d) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const cfg = {
  base: (kv.base ?? 'https://api2.warera.io/trpc').replace(/\/+$/, ''),
  out: path.resolve(kv.out ?? path.join('probe-output', stamp)),
  delay: num(kv.delay, 1200),
  maxRequests: num(kv['max-requests'], 300),
  maxCompanyPages: num(kv['max-company-pages'], 60),
  citizenPages: flags.has('full-citizens') ? 200 : 3,
  keyCompare: flags.has('key-compare'),
  skipExtras: flags.has('skip-extras'),
};
const ids = {
  country: kv.country ?? '6813b6d546e731854c7ac845',
  user: kv.user ?? '6a5c1e58e6be3b582b0baf3e',
  company: kv.company ?? '6a681e1da0e39dcd5116cdeb',
  party: kv.party ?? '6a79de6975f7e0a849585df8',
  mu: kv.mu ?? '69f562f5747ceee9f38d631d',
};
const KEY = (process.env.WARERA_API_KEY ?? '').trim() || null;

const state = { requests: 0, retries: [], rateLimited: 0, auth: 'anon', authStyle: 'none', variant: null, seq: 0, lastAt: 0, headerNames: new Set() };
const analysis = { tool: VERSION, startedAt: new Date().toISOString(), ids, errors: [], redactedKeys: [] };
const redacted = new Set();

// ------------------------------------------------------------------ helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const idOf = (o) => (isObj(o) ? (o._id ?? o.id ?? null) : null);
const asId = (v) => (typeof v === 'string' ? v : isObj(v) ? idOf(v) : null);
const numericLike = (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v));
const brief = (v) => (v === null || ['number', 'boolean'].includes(typeof v) ? v : typeof v === 'string' ? (v.length > 60 ? `${v.slice(0, 57)}...` : v) : Array.isArray(v) ? `array(${v.length})` : 'object');

function* walk(v, p = '', depth = 0) {
  yield [p, v];
  if (depth > 10) return;
  if (Array.isArray(v)) { for (const x of v.slice(0, 50)) yield* walk(x, `${p}[]`, depth + 1); }
  else if (isObj(v)) { for (const k of Object.keys(v)) yield* walk(v[k], p ? `${p}.${k}` : k, depth + 1); }
}
function shapeOf(v, max = 300) {
  const seen = new Map();
  for (const [p, x] of walk(v)) {
    if (!p) continue;
    const t = x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x;
    const prev = seen.get(p);
    if (!prev) seen.set(p, new Set([t])); else prev.add(t);
    if (seen.size >= max) break;
  }
  return [...seen].map(([path_, t]) => `${path_}: ${[...t].join('|')}`);
}
function findItems(data) {
  if (Array.isArray(data)) return { items: data, key: '(root)' };
  if (!isObj(data)) return { items: [], key: null };
  for (const k of ['items', 'data', 'results', 'companies', 'users', 'members', 'list']) if (Array.isArray(data[k])) return { items: data[k], key: k };
  const k = Object.keys(data).find((x) => Array.isArray(data[x]));
  return k ? { items: data[k], key: k } : { items: [], key: null };
}
function cursorInfo(data) {
  if (!isObj(data)) return {};
  const keys = Object.keys(data);
  const cursorKey = keys.find((k) => /^next.?cursor$/i.test(k)) ?? keys.find((k) => /cursor/i.test(k)) ?? null;
  const moreKey = keys.find((k) => /^(has.?more|has.?next.?page|more)$/i.test(k)) ?? null;
  const totalKey = keys.find((k) => /^(total|totalCount|count)$/i.test(k)) ?? null;
  return { cursorKey, cursor: cursorKey ? data[cursorKey] : undefined, moreKey, hasMore: moreKey ? data[moreKey] : undefined, totalKey, total: totalKey ? data[totalKey] : undefined };
}

// ------------------------------------------------------------------ sanitizing (applied to everything written to disk)
const SECRET_KEY = /(api[-_]?key|token|secret|passw|cookie|authorization|session|e-?mail|jwt|refresh|discord|steam|google|telegram|twitter|facebook|phone|ip_?address)/i;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function maskString(s) {
  let out = s.replace(JWT, '[REDACTED_JWT]').replace(EMAIL, '[REDACTED_EMAIL]');
  if (KEY && KEY.length >= 6) out = out.split(KEY).join('[REDACTED_KEY]');
  return out;
}
function sanitize(v, key = '') {
  if (key && SECRET_KEY.test(key)) { redacted.add(key); return '[REDACTED]'; }
  if (typeof v === 'string') return maskString(v);
  if (Array.isArray(v)) return v.map((x) => sanitize(x));
  if (isObj(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = sanitize(v[k], k); return o; }
  return v;
}

// ------------------------------------------------------------------ output
let dirsReady = false;
async function ensureDirs() { if (!dirsReady) { await mkdir(path.join(cfg.out, 'fixtures'), { recursive: true }); dirsReady = true; } }
async function writeJson(rel, obj) { await ensureDirs(); await writeFile(path.join(cfg.out, rel), JSON.stringify(obj, null, 2), 'utf8'); }
async function logLine(o) { await ensureDirs(); await appendFile(path.join(cfg.out, 'requests.jsonl'), `${JSON.stringify(o)}\n`, 'utf8'); }
async function writeFixture(fx) {
  const name = `${String(++state.seq).padStart(3, '0')}_${fx.proc}__${fx.label}`.replace(/[^A-Za-z0-9_.-]/g, '_');
  const text = JSON.stringify(fx, null, 2);
  await ensureDirs();
  if (text.length > 1_500_000) {
    const slim = { ...fx, response: { ...fx.response, body: { truncated: true, sizeChars: text.length, shape: shapeOf(fx.response.body, 200) } } };
    await writeFile(path.join(cfg.out, 'fixtures', `${name}.json`), JSON.stringify(slim, null, 2), 'utf8');
  } else await writeFile(path.join(cfg.out, 'fixtures', `${name}.json`), text, 'utf8');
}

// ------------------------------------------------------------------ HTTP
const HEADER_OK = /^(content-type|content-length|cache-control|age|etag|vary|date|server|retry-after|x-ratelimit.*|ratelimit.*|x-rate.*|x-request-id|cf-cache-status|access-control-allow-.*)$/i;
async function httpOnce({ method, url, headers, body }) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(25_000) });
    const text = await res.text();
    const h = {};
    for (const [k, v] of res.headers) { state.headerNames.add(k.toLowerCase()); if (HEADER_OK.test(k)) h[k.toLowerCase()] = maskString(v); }
    return { status: res.status, headers: h, text, ms: Date.now() - t0 };
  } catch (e) {
    return { status: 0, headers: {}, text: '', ms: Date.now() - t0, networkError: maskString(`${e?.name ?? 'Error'}: ${e?.message ?? e}`).slice(0, 300) };
  }
}
async function request(spec, tag) {
  for (let attempt = 0; ; attempt++) {
    if (state.requests >= cfg.maxRequests) throw new Error('request budget exhausted');
    const wait = state.lastAt + cfg.delay - Date.now(); if (wait > 0) await sleep(wait);
    state.lastAt = Date.now(); state.requests++;
    const r = await httpOnce(spec);
    await logLine({ n: state.requests, tag, method: spec.method, path: spec.url.replace(cfg.base, ''), status: r.status, ms: r.ms, bytes: r.text.length, err: r.networkError });
    if ((r.status === 429 || [502, 503, 504].includes(r.status)) && attempt < 3) {
      const ra = Number(r.headers['retry-after']);
      const waitMs = Number.isFinite(ra) && ra >= 0 ? Math.min(ra * 1000, 60_000) : 8000 * (attempt + 1);
      state.retries.push({ tag, status: r.status, waitMs }); if (r.status === 429) state.rateLimited++;
      await sleep(waitMs); continue;
    }
    return r;
  }
}

// ------------------------------------------------------------------ tRPC request formats
const VARIANTS = [
  { id: 'GET_plain', method: 'GET', batch: false, wrapped: false },
  { id: 'POST_plain', method: 'POST', batch: false, wrapped: false },
  { id: 'GET_json_wrapped', method: 'GET', batch: false, wrapped: true },
  { id: 'POST_json_wrapped', method: 'POST', batch: false, wrapped: true },
  { id: 'GET_batch_plain', method: 'GET', batch: true, wrapped: false },
  { id: 'POST_batch_plain', method: 'POST', batch: true, wrapped: false },
  { id: 'GET_batch_json_wrapped', method: 'GET', batch: true, wrapped: true },
  { id: 'POST_batch_json_wrapped', method: 'POST', batch: true, wrapped: true },
];
function buildSpec(v, proc, input) {
  const has = input !== undefined;
  const wrap = (x) => (v.wrapped ? { json: x } : x);
  const headers = { accept: 'application/json' };
  if (state.auth === 'key' && KEY) { if (state.authStyle === 'bearer') headers.authorization = `Bearer ${KEY}`; else headers['x-api-key'] = KEY; }
  let url = `${cfg.base}/${proc}`; let body;
  if (v.method === 'GET') {
    const q = []; if (v.batch) q.push('batch=1');
    if (has) q.push(`input=${encodeURIComponent(JSON.stringify(v.batch ? { 0: wrap(input) } : wrap(input)))}`);
    else if (v.batch) q.push(`input=${encodeURIComponent('{"0":{}}')}`);
    if (q.length) url += `?${q.join('&')}`;
  } else {
    headers['content-type'] = 'application/json';
    if (v.batch) url += '?batch=1';
    if (has) body = JSON.stringify(v.batch ? { 0: wrap(input) } : wrap(input));
    else if (v.batch) body = '{"0":{}}';
  }
  return { method: v.method, url, headers, body };
}
function errInfo(e) {
  const x = isObj(e) && isObj(e.json) ? e.json : e;
  if (!isObj(x)) return { message: String(x).slice(0, 200) };
  return { message: typeof x.message === 'string' ? maskString(x.message).slice(0, 300) : undefined, code: x.code, httpStatus: x.data?.httpStatus, trpcCode: x.data?.code, path: x.data?.path, dataKeys: isObj(x.data) ? Object.keys(x.data) : undefined };
}
function unwrapJson(j) {
  if (Array.isArray(j)) { const r = unwrapJson(j[0]); return { ...r, envelope: `batch[${r.envelope}]` }; }
  if (isObj(j)) {
    if (j.error !== undefined && j.result === undefined) return { envelope: 'trpc-error', error: errInfo(j.error) };
    if (isObj(j.result) && j.result.data !== undefined) {
      let d = j.result.data; let env = 'trpc';
      if (isObj(d) && 'json' in d && Object.keys(d).every((k) => k === 'json' || k === 'meta')) { d = d.json; env = 'trpc+superjson'; }
      return { envelope: env, data: d };
    }
    if (j.result !== undefined) return { envelope: 'trpc-no-data', data: j.result };
  }
  return { envelope: 'bare', data: j };
}
function parseBody(text) { if (!text) return { parsed: false }; try { const json = JSON.parse(text); return { parsed: true, json, ...unwrapJson(json) }; } catch { return { parsed: false }; } }

async function call(proc, input, { label = 'main', save = 'now' } = {}) {
  const v = state.variant ?? VARIANTS[0];
  const spec = buildSpec(v, proc, input);
  const r = await request(spec, `${proc}:${label}`);
  const u = parseBody(r.text);
  const ok = r.status >= 200 && r.status < 300 && u.parsed && !u.error && u.data !== undefined;
  const fixture = {
    tool: VERSION, proc, label, capturedAt: new Date().toISOString(),
    request: { method: v.method, variant: v.id, path: spec.url.replace(cfg.base, ''), input: sanitize(input) },
    response: { status: r.status, headers: r.headers, envelope: u.envelope ?? null, ms: r.ms, networkError: r.networkError, body: u.parsed ? sanitize(u.json) : sanitize(maskString(r.text.slice(0, 2000))) },
  };
  if (save === 'now') await writeFixture(fixture);
  return { ok, status: r.status, data: u.data, error: u.error ?? (r.networkError ? { message: r.networkError } : undefined), envelope: u.envelope, headers: r.headers, fixture, ms: r.ms };
}

async function section(name, fn) {
  try { analysis[name] = await fn(); } catch (e) { analysis.errors.push({ section: name, message: maskString(String(e?.message ?? e)).slice(0, 300) }); console.error(`  ! ${name}: ${e?.message ?? e}`); if (/budget exhausted/.test(String(e?.message))) throw e; }
}

// ------------------------------------------------------------------ pagination (generic, evidence-based)
async function paginate(proc, base, { limitKey, limit, cursorKey = 'cursor', maxPages, label }) {
  const pages = []; const seenCursor = new Set(); const seenIds = new Set(); const all = [];
  let dup = 0; let cursor; let stop = ''; let fallback = false;
  for (let n = 1; ; n++) {
    const input = { ...base, [limitKey]: limit }; if (cursor !== undefined) input[cursorKey] = cursor;
    const r = await call(proc, input, { label: `${label}_p${String(n).padStart(3, '0')}`, save: 'defer' });
    if (!r.ok) { pages.push({ n, failed: true, status: r.status, error: r.error, fixture: r.fixture }); stop = `request_failed(${r.status}${r.error?.message ? `: ${r.error.message}` : ''})`; break; }
    const { items, key } = findItems(r.data); const ci = cursorInfo(r.data);
    for (const it of items) { const id = idOf(it); if (id !== null) { if (seenIds.has(id)) dup++; else seenIds.add(id); } all.push(it); }
    pages.push({ n, count: items.length, itemsKey: key, cursorKey: ci.cursorKey, cursor: brief(ci.cursor), hasMoreKey: ci.moreKey, hasMore: ci.hasMore, totalKey: ci.totalKey, total: ci.total, topKeys: isObj(r.data) ? Object.keys(r.data) : null, fixture: r.fixture });
    if (ci.hasMore === false) { stop = 'has_more_false'; break; }
    let next = ci.cursor;
    if (next === null || next === undefined || next === '') {
      if (ci.hasMore === true || (!ci.cursorKey && items.length >= limit)) {
        const last = idOf(items[items.length - 1]);
        if (last && (n === 1 || fallback)) { next = last; fallback = true; }
      }
      if (next === null || next === undefined || next === '') { stop = items.length === 0 ? 'empty_page' : 'no_next_cursor'; break; }
    }
    if (items.length === 0) { stop = 'empty_page'; break; }
    const sig = JSON.stringify(next);
    if (seenCursor.has(sig)) { stop = 'cursor_loop'; break; }
    seenCursor.add(sig);
    if (n >= maxPages) { stop = 'max_pages'; break; }
    cursor = next;
  }
  const keep = pages.length <= 6 ? pages : [...pages.slice(0, 2), ...pages.slice(-2)];
  for (const p of keep) if (p.fixture) await writeFixture(p.fixture);
  const complete = ['has_more_false', 'no_next_cursor'].includes(stop) && !fallback;
  return {
    proc, input: sanitize(base), limit, pages: pages.length, itemsCollected: all.length, uniqueIds: seenIds.size, duplicates: dup, stop, complete,
    completeInferredOnly: ['has_more_false', 'no_next_cursor'].includes(stop) && fallback,
    cursorSource: fallback ? 'lastItemId (fallback guess - cursor field NOT found in response)' : (pages[0]?.cursorKey ? `response.${pages[0].cursorKey}` : 'none'),
    cursorKeyFound: pages[0]?.cursorKey ?? null, pageSummaries: pages.map(({ fixture, ...rest }) => rest), items: all,
  };
}

// ------------------------------------------------------------------ analysis helpers
function pathsMatching(obj, re, { max = 80 } = {}) {
  const out = [];
  for (const [p, v] of walk(obj)) { if (p && re.test(p)) { out.push({ path: p, value: brief(v) }); if (out.length >= max) break; } }
  return out;
}
function ownerKeysOf(item) { return Object.keys(item).filter((k) => /^(user|owner|ownerId|userId|user_id|employer|company_owner)$/i.test(k)); }
function analyzeCompanies(items, userId) {
  const keys = new Set(); items.forEach((i) => isObj(i) && Object.keys(i).forEach((k) => keys.add(k)));
  const nameKeys = [...keys].filter((k) => /name/i.test(k));
  const ownerKeys = [...keys].filter((k) => /^(user|owner|ownerId|userId|user_id|employer|company_owner)$/i.test(k));
  let ownerMissing = 0; let ownerMatch = 0; let ownerForeign = 0; let nameMissing = 0; const lens = []; const managerLike = [...keys].filter((k) => /manager/i.test(k));
  for (const it of items) {
    if (!isObj(it)) continue;
    const present = ownerKeysOf(it);
    if (!present.length) ownerMissing++;
    else if (present.some((k) => asId(it[k]) === userId)) ownerMatch++;
    else ownerForeign++;
    const nm = nameKeys.map((k) => it[k]).find((x) => typeof x === 'string');
    if (nm === undefined) nameMissing++; else lens.push([...nm].length);
  }
  return { total: items.length, keysSeen: [...keys].sort(), nameKeys, ownerKeys, managerLikeKeys: managerLike, ownerMissing, ownerMatchesUser: ownerMatch, ownerForeign, nameMissing, nameLengthObserved: lens.length ? { min: Math.min(...lens), max: Math.max(...lens), note: 'lower bound only - the game limit itself is NOT probed' } : null };
}

// ------------------------------------------------------------------ phases
async function transportMatrix() {
  const input = { countryId: ids.country };
  const rows = [];
  const styles = state.auth === 'key' ? ['x-api-key', 'bearer'] : ['none'];
  for (const style of styles) {
    state.authStyle = style;
    for (const v of VARIANTS) {
      const spec = buildSpec(v, 'country.getCountryById', input);
      const r = await request(spec, `matrix:${v.id}`);
      const u = parseBody(r.text);
      const ok = r.status >= 200 && r.status < 300 && u.parsed && !u.error && u.data !== undefined && u.data !== null;
      const honored = ok && JSON.stringify(u.data).includes(ids.country);
      rows.push({ auth: state.auth, authStyle: style, variant: v.id, status: r.status, envelope: u.envelope ?? null, parsed: u.parsed, ok, inputHonored: honored, error: u.error?.message ?? r.networkError, bytes: r.text.length, ms: r.ms, headers: r.headers });
      if (ok && !state.variant && honored && !v.batch) { /* keep scanning to record everything */ }
    }
    if (rows.some((x) => x.ok && x.authStyle === style)) break;
  }
  const good = rows.filter((x) => x.ok && x.inputHonored);
  const usable = good.length ? good : rows.filter((x) => x.ok);
  const chosen = usable[0] ?? null;
  if (chosen) { state.variant = VARIANTS.find((v) => v.id === chosen.variant); state.authStyle = chosen.authStyle; }
  return {
    rows, chosen: chosen?.variant ?? null, chosenAuth: chosen ? { auth: chosen.auth, style: chosen.authStyle } : null,
    getWorks: rows.some((x) => x.variant.startsWith('GET') && x.ok && x.inputHonored), postWorks: rows.some((x) => x.variant.startsWith('POST') && x.ok && x.inputHonored),
    batchWorks: rows.some((x) => x.variant.includes('batch') && x.ok && x.inputHonored), superjsonWrappedWorks: rows.some((x) => x.variant.includes('json_wrapped') && !x.variant.includes('batch') && x.ok && x.inputHonored),
    envelopeSeen: [...new Set(rows.filter((x) => x.ok).map((x) => x.envelope))],
  };
}

async function errorFormats() {
  const probes = [
    ['user.getUserById', { userId: '000000000000000000000000' }, 'nonexistent_id'],
    ['user.getUserById', { userId: 'not-an-id' }, 'malformed_id'],
    ['user.getUserById', {}, 'missing_input'],
    ['zzz.notARealProcedure', { a: 1 }, 'unknown_procedure'],
  ];
  const out = [];
  for (const [proc, input, label] of probes) {
    const r = await call(proc, input, { label });
    out.push({ label, proc, status: r.status, ok: r.ok, envelope: r.envelope, error: r.error, dataIsNull: r.data === null });
  }
  return out;
}

async function runAll() {
  console.log(`WarEra probe ${VERSION} -> ${cfg.out}\n  base=${cfg.base} delay=${cfg.delay}ms budget=${cfg.maxRequests} key=${KEY ? 'present (never written)' : 'none'}`);
  await ensureDirs();

  // 1. transport
  console.log('1/9 transport matrix (anonymous first)');
  state.auth = KEY && flags.has('use-key') ? 'key' : 'anon';
  let tm = await transportMatrix();
  if (!tm.chosen && state.auth === 'anon' && KEY) { console.log('   anonymous failed; retrying with API key'); state.auth = 'key'; const tm2 = await transportMatrix(); tm = { ...tm2, anonymousRows: tm.rows }; }
  analysis.transport = tm;
  analysis.anonymousWorks = tm.chosenAuth?.auth === 'anon' ? true : (state.auth === 'anon' ? false : 'no (a key was needed)');
  if (!tm.chosen) {
    console.error('   No transport variant returned usable data. See transport.rows in analysis.json (status / error per variant).');
    if (!KEY) console.error('   Hint: authentication may be required. Set WARERA_API_KEY and rerun.');
    return;
  }
  console.log(`   chosen: ${tm.chosen} (auth=${state.auth})  GET=${tm.getWorks} POST=${tm.postWorks} batch=${tm.batchWorks}`);

  // 2. error formats
  console.log('2/9 error formats');
  await section('errorFormats', errorFormats);

  // 3. country + government
  console.log('3/9 country + government');
  await section('country', async () => {
    const c = await call('country.getCountryById', { countryId: ids.country });
    const all = await call('country.getAllCountries', undefined);
    const list = all.ok ? findItems(all.data).items : [];
    return { ok: c.ok, shape: c.ok ? shapeOf(c.data) : null, relationPaths: c.ok ? pathsMatching(c.data, /(government|president|capital|ally|alliance|party|region|citizen|population)/i, { max: 40 }) : null,
      allCountries: { ok: all.ok, count: list.length, containsTestCountry: list.some((x) => idOf(x) === ids.country), itemKeys: list[0] && isObj(list[0]) ? Object.keys(list[0]) : null } };
  });
  await section('government', async () => {
    const g = await call('government.getByCountryId', { countryId: ids.country });
    const cs = await call('government.getCongressSeats', { countryId: ids.country });
    const roleValues = {};
    if (g.ok) for (const [p, v] of walk(g.data)) { const last = p.split('.').pop() ?? ''; if (typeof v === 'string' && v.length < 60 && /(role|type|position|office|title)/i.test(last.replace(/\[\]/g, ''))) { (roleValues[p] ??= new Set()).add(v); } }
    return { ok: g.ok, topKeys: g.ok && isObj(g.data) ? Object.keys(g.data) : null, shape: g.ok ? shapeOf(g.data, 250) : null, roleLikeValues: Object.fromEntries(Object.entries(roleValues).map(([k, s]) => [k, [...s].slice(0, 30)])),
      customTitles: g.ok && isObj(g.data) ? g.data.customTitles ?? null : null, testUserAppears: g.ok ? JSON.stringify(g.data).includes(ids.user) : null,
      congress: { ok: cs.ok, shape: cs.ok ? shapeOf(cs.data, 120) : null } };
  });

  // 4. user
  console.log('4/9 user profile');
  let profile = null; let username = null;
  await section('user', async () => {
    const u = await call('user.getUserById', { userId: ids.user });
    const lite = await call('user.getUserLite', { userId: ids.user });
    const skills = await call('user.getUserSkills', { userId: ids.user });
    profile = u.ok ? u.data : null;
    username = (isObj(profile) && typeof profile.username === 'string' ? profile.username : null) ?? (lite.ok && isObj(lite.data) && typeof lite.data.username === 'string' ? lite.data.username : null);
    return { ok: u.ok, username: username ? '(captured in fixture)' : null, shape: u.ok ? shapeOf(u.data, 400) : null,
      relationFields: u.ok ? pathsMatching(u.data, /(country|citizen|party|(^|\.)mu(\.|$)|militaryUnit|military|unit|role|office|government|gov|ambassador|company|companies)/i, { max: 80 }) : null,
      liteOk: lite.ok, skillsOk: skills.ok };
  });

  // 5. companies (core of verification)
  console.log('5/9 companies (full cursor pagination)');
  let companyItems = [];
  await section('companies', async () => {
    const pg = await paginate('company.getCompanies', { userId: ids.user }, { limitKey: 'perPage', limit: 100, maxPages: cfg.maxCompanyPages, label: 'listByUser' });
    companyItems = pg.items;
    const stats = analyzeCompanies(companyItems, ids.user);
    const idsInList = companyItems.map(idOf).filter(Boolean);
    const sample = [ids.company, ...idsInList.filter((x) => x !== ids.company)].slice(0, 6);
    const byId = [];
    for (const cid of sample) {
      const r = await call('company.getById', { companyId: cid }, { label: `byId_${cid.slice(-6)}` });
      const listed = companyItems.find((x) => idOf(x) === cid);
      const d = r.ok && isObj(r.data) ? r.data : null;
      const nk = d ? Object.keys(d).find((k) => /^name$/i.test(k)) ?? Object.keys(d).find((k) => /name/i.test(k)) : null;
      const lk = listed ? Object.keys(listed).find((k) => /^name$/i.test(k)) ?? Object.keys(listed).find((k) => /name/i.test(k)) : null;
      const ok_ = d ? ownerKeysOf(d) : [];
      const mgr = await call('manager.getByCompanyId', { companyId: cid }, { label: `manager_${cid.slice(-6)}` });
      byId.push({ companyIdTail: cid.slice(-6), inListing: !!listed, getByIdOk: r.ok, nameKey: nk, nameEqualsListing: d && listed && nk && lk ? d[nk] === listed[lk] : null,
        ownerKeysInGetById: ok_, ownerEqualsTestUser: d ? ok_.some((k) => asId(d[k]) === ids.user) : null, managerCallOk: mgr.ok, managerIsNull: mgr.ok ? mgr.data === null : null, managerShapeIfAny: mgr.ok && mgr.data ? shapeOf(mgr.data, 40) : null });
    }
    const { items, ...rest } = pg;
    return { pagination: rest, listing: stats, testCompanyInListing: idsInList.includes(ids.company), getByIdChecks: byId,
      verdict: {
        listingGivesNameForEveryCompany: stats.total > 0 ? stats.nameMissing === 0 : null,
        listingGivesOwnerForEveryCompany: stats.total > 0 ? stats.ownerMissing === 0 : null,
        listingHasForeignOwners: stats.ownerForeign > 0,
        listingComplete: pg.complete, note: 'A verification design may rely on a field only if it is present for EVERY item; otherwise confirm with company.getById (see getByIdChecks).' } };
  });

  // 6. damage / rankings
  console.log('6/9 damage + rankings');
  await section('damage', async () => {
    const out = { profileDamagePaths: profile ? pathsMatching(profile, /damage/i, { max: 60 }) : null, rankings: {} };
    for (const type of ['userDamages', 'weeklyUserDamages']) {
      const around = await call('ranking.getRankingAround', { rankingType: type, entityId: ids.user }, { label: `around_${type}` });
      let row = null;
      if (around.ok) for (const [, v] of walk(around.data)) { if (isObj(v) && Object.values(v).some((x) => x === ids.user || asId(x) === ids.user)) { row = v; break; } }
      const rowNums = row ? Object.entries(row).filter(([, v]) => numericLike(v)).map(([k, v]) => [k, Number(v)]) : [];
      const matches = [];
      if (profile) for (const [p, v] of walk(profile)) { if (!numericLike(v)) continue; for (const [k, n] of rowNums) if (Number(v) === n && n > 0 && (n >= 1000 || /damage/i.test(p))) matches.push({ profilePath: p, equalsRankingField: k, value: Number(v) }); }
      const page = await call('ranking.getRankingPage', { rankingType: type, limit: 3 }, { label: `page_${type}` });
      out.rankings[type] = { aroundOk: around.ok, userRowKeys: row ? Object.keys(row) : null, userRowNumericFields: Object.fromEntries(rowNums), profileFieldsEqualToRankingValue: matches, pageOk: page.ok, pageShape: page.ok ? shapeOf(page.data, 60) : null };
    }
    return out;
  });

  // 7. party / MU / M1 findings
  console.log('7/9 party + military unit (M1 cross-checks)');
  await section('party', async () => {
    const p = await call('party.getById', { partyId: ids.party });
    const inact = await call('party.getInactiveMemberIds', { partyId: ids.party });
    const d = p.ok && isObj(p.data) ? p.data : null;
    const members = d && Array.isArray(d.members) ? d.members : null;
    const memberId = (m) => (typeof m === 'string' ? m : asId(m?.user) ?? asId(m?.userId) ?? idOf(m));
    const memberIds = members ? members.map(memberId).filter(Boolean) : [];
    const inactiveIds = inact.ok && Array.isArray(inact.data) ? inact.data.map((x) => (typeof x === 'string' ? x : memberId(x))).filter(Boolean) : null;
    const lst = await call('party.getManyPaginated', { countryId: ids.country, limit: 100 }, { label: 'listByCountry' });
    const items = lst.ok ? findItems(lst.data).items : [];
    return {
      ok: p.ok, topKeys: d ? Object.keys(d) : null, shape: d ? shapeOf(d, 200) : null,
      M1_membersArray: { present: !!members, length: members?.length ?? null, elementType: members?.[0] === undefined ? null : typeof members[0], elementKeys: isObj(members?.[0]) ? Object.keys(members[0]) : null, roleValues: isObj(members?.[0]) ? [...new Set(members.map((m) => m.role).filter((x) => typeof x === 'string'))].slice(0, 20) : null, testUserIsMember: memberIds.includes(ids.user) },
      leadershipFields: d ? pathsMatching(d, /^(leader|treasurer|founder|owner|president|member.?count|members.?count|count)/i, { max: 20 }) : null,
      M1_inactiveIds: { ok: inact.ok, count: inactiveIds?.length ?? null, allInsideMembers: inactiveIds && members ? inactiveIds.every((x) => memberIds.includes(x)) : null, notInMembersCount: inactiveIds && members ? inactiveIds.filter((x) => !memberIds.includes(x)).length : null, containsTestUser: inactiveIds ? inactiveIds.includes(ids.user) : null,
        interpretation: 'Inactive ids are a subset-of/overlap-with members only as observed here; they are NOT treated as proof of leaving (M1 rule).' },
      listByCountry: { ok: lst.ok, count: items.length, containsTestParty: items.some((x) => idOf(x) === ids.party), cursor: lst.ok ? cursorInfo(lst.data) : null, itemKeys: items[0] && isObj(items[0]) ? Object.keys(items[0]) : null },
    };
  });
  await section('mu', async () => {
    const m = await call('mu.getById', { muId: ids.mu });
    const mem = await call('muMember.getByMu', { muId: ids.mu });
    const d = m.ok && isObj(m.data) ? m.data : null;
    const ownerCandidates = d ? Object.keys(d).filter((k) => /^(user|owner|ownerId|userId|leader|commander|creator|founder)$/i.test(k)).map((k) => ({ key: k, type: Array.isArray(d[k]) ? 'array' : typeof d[k], value: isObj(d[k]) ? `object(${Object.keys(d[k]).join(',')})` : brief(d[k]) })) : null;
    let ownerResolved = null;
    const ownerId = d ? asId(d.user) : null;
    if (ownerId) { const o = await call('user.getUserLite', { userId: ownerId }, { label: 'muOwnerLookup' }); ownerResolved = { id: ownerId, resolvesToUser: o.ok && o.data !== null, equalsTestUser: ownerId === ids.user }; }
    const mItems = mem.ok ? findItems(mem.data).items : [];
    const byUser = await call('mu.getManyPaginated', { userId: ids.user, limit: 20 }, { label: 'byUserId' });
    const byMember = await call('mu.getManyPaginated', { memberId: ids.user, limit: 20 }, { label: 'byMemberId' });
    const has = (r) => (r.ok ? findItems(r.data).items.some((x) => idOf(x) === ids.mu) : null);
    return {
      ok: m.ok, topKeys: d ? Object.keys(d) : null, shape: d ? shapeOf(d, 200) : null,
      M1_ownerField_user: { present: !!d && 'user' in d, candidates: ownerCandidates, resolved: ownerResolved },
      members: { ok: mem.ok, count: mItems.length, itemKeys: isObj(mItems[0]) ? Object.keys(mItems[0]) : null, roleLikeValues: isObj(mItems[0]) ? [...new Set(mItems.flatMap((x) => Object.entries(x).filter(([k, v]) => /role|rank|position/i.test(k) && typeof v === 'string').map(([, v]) => v)))].slice(0, 20) : null, testUserInMembers: mem.ok ? JSON.stringify(mem.data).includes(ids.user) : null, shape: mem.ok ? shapeOf(mem.data, 80) : null },
      reverseLookup: { byUserId_containsTestMu: has(byUser), byMemberId_containsTestMu: has(byMember), byUserIdOk: byUser.ok, byMemberIdOk: byMember.ok },
      profileMuFields: profile ? pathsMatching(profile, /(^|\.)(mu|militaryUnit|unit)(\.|$)/i, { max: 15 }) : null,
    };
  });

  // 8. search + citizens + extras
  console.log('8/9 search + citizens');
  await section('search', async () => {
    if (!username) return { skipped: 'username not available from profile' };
    const res = {};
    for (const [label, text] of [['exact', username], ['lower', username.toLowerCase()], ['upper', username.toUpperCase()]]) {
      if (label !== 'exact' && text === username) { res[label] = { skipped: 'same as exact' }; continue; }
      const r = await call('search.searchUsers', { searchText: text }, { label: `searchUsers_${label}` });
      const items = r.ok ? findItems(r.data).items : [];
      res[label] = { ok: r.ok, shape: r.ok ? shapeOf(r.data, 50) : null, count: items.length, containsTestUser: r.ok ? JSON.stringify(r.data).includes(ids.user) : null };
    }
    return res;
  });
  await section('citizens', async () => {
    const pg = await paginate('user.getUsersByCountry', { countryId: ids.country }, { limitKey: 'limit', limit: 100, maxPages: cfg.citizenPages, label: 'citizens' });
    const { items, ...rest } = pg;
    return { ...rest, scannedAllPages: pg.complete, testUserFoundInScannedPages: items.some((x) => idOf(x) === ids.user), itemKeys: isObj(items[0]) ? Object.keys(items[0]) : null,
      note: cfg.citizenPages < 200 ? 'Only the first pages were scanned (use --full-citizens for all); "not found" is inconclusive unless complete=true.' : undefined };
  });
  if (!cfg.skipExtras) {
    await section('alliance', async () => { const r = await call('alliance.getManyPaginated', { page: 1, limit: 2 }); return { ok: r.ok, shape: r.ok ? shapeOf(r.data, 80) : null }; });
  }

  // 9. key vs anonymous
  if (cfg.keyCompare && KEY && state.auth === 'anon') {
    console.log('9/9 anonymous vs key comparison');
    await section('authCompare', async () => {
      const anon = await call('company.getCompanies', { userId: ids.user, perPage: 100 }, { label: 'cmp_anon', save: 'defer' });
      state.auth = 'key'; state.authStyle = 'x-api-key';
      const keyed = await call('company.getCompanies', { userId: ids.user, perPage: 100 }, { label: 'cmp_key', save: 'defer' });
      state.auth = 'anon'; state.authStyle = 'none';
      return { anonStatus: anon.status, keyStatus: keyed.status, sameItemCount: anon.ok && keyed.ok ? findItems(anon.data).items.length === findItems(keyed.data).items.length : null, rateLimitHeadersAnon: anon.headers, rateLimitHeadersKey: keyed.headers };
    });
  } else console.log('9/9 skipped (use --key-compare with WARERA_API_KEY set)');
}

// ------------------------------------------------------------------ report
function yn(v) { return v === true ? 'YES' : v === false ? 'NO' : 'unknown'; }
function buildReport() {
  const a = analysis; const L = [];
  const t = a.transport; const co = a.companies; const m1p = a.party; const m1m = a.mu; const dm = a.damage;
  L.push(`# WarEra probe report (tool ${VERSION})`, '', `Generated ${new Date().toISOString()} - requests sent: ${state.requests} - base: ${cfg.base}`, '',
    '> Everything below is what THIS run observed. "unknown" means not observed. Nothing here is taken from documentation.', '', '## Key findings', '');
  L.push(`- Anonymous access works: **${a.anonymousWorks}**`);
  if (t) L.push(`- Transport chosen: **${t.chosen ?? 'NONE worked'}**; GET ${yn(t.getWorks)}, POST ${yn(t.postWorks)}, batch ${yn(t.batchWorks)}, \`{"json":...}\` wrapping ${yn(t.superjsonWrappedWorks)}; envelope(s): ${(t.envelopeSeen ?? []).join(', ') || 'n/a'}`);
  if (co?.pagination) {
    const p = co.pagination; const s = co.listing;
    L.push(`- Companies: ${p.itemsCollected} collected in ${p.pages} page(s); stop=\`${p.stop}\`; complete=${yn(p.complete)}${p.completeInferredOnly ? ' (INFERRED only - cursor field not found)' : ''}; cursor source: ${p.cursorSource}`);
    L.push(`- Company fields: name keys [${s.nameKeys.join(', ')}]; owner keys [${s.ownerKeys.join(', ')}]; owner missing in ${s.ownerMissing}/${s.total}, matches test user in ${s.ownerMatchesUser}, foreign in ${s.ownerForeign}; test company in listing: ${yn(co.testCompanyInListing)}`);
    L.push(`- getById vs listing: ${co.getByIdChecks.map((x) => `${x.companyIdTail}: name=${yn(x.nameEqualsListing)} owner=${yn(x.ownerEqualsTestUser)} managerNull=${yn(x.managerIsNull)}`).join(' | ')}`);
  } else L.push('- Companies: NOT collected (see errors)');
  if (dm?.rankings) for (const [k, v] of Object.entries(dm.rankings)) L.push(`- Damage via ranking \`${k}\`: around ok=${yn(v.aroundOk)}; profile fields equal to ranking value: ${v.profileFieldsEqualToRankingValue.length ? v.profileFieldsEqualToRankingValue.map((x) => `${x.profilePath}=${x.value}`).join(', ') : 'none found'}`);
  if (m1m) L.push(`- M1 mu.getById.user: present=${yn(m1m.M1_ownerField_user?.present)}; resolved=${JSON.stringify(m1m.M1_ownerField_user?.resolved)}`);
  if (m1p) L.push(`- M1 party.getById.members[]: present=${yn(m1p.M1_membersArray?.present)} (length ${m1p.M1_membersArray?.length}); test user is member=${yn(m1p.M1_membersArray?.testUserIsMember)}; inactive ids inside members=${yn(m1p.M1_inactiveIds?.allInsideMembers)} (not proof of leaving)`);
  L.push(`- Rate limiting: HTTP 429 seen ${state.rateLimited}x; rate-limit-like headers present: ${[...state.headerNames].filter((h) => /rate|limit|retry/.test(h)).join(', ') || 'none observed'}`);
  if (a.errors.length) L.push('', '## Errors during the run', '', ...a.errors.map((e) => `- ${e.section}: ${e.message}`));
  L.push('', '## Details (JSON)', '');
  for (const k of ['transport', 'errorFormats', 'country', 'government', 'user', 'companies', 'damage', 'party', 'mu', 'search', 'citizens', 'alliance', 'authCompare']) {
    if (a[k] === undefined) continue;
    let s = JSON.stringify(a[k], null, 2); if (s.length > 12_000) s = `${s.slice(0, 12_000)}\n... (truncated here; full data in analysis.json)`;
    L.push(`### ${k}`, '```json', s, '```', '');
  }
  return L.join('\n');
}

async function finish() {
  analysis.finishedAt = new Date().toISOString();
  analysis.requestsSent = state.requests; analysis.rateLimited = state.rateLimited; analysis.retries = state.retries;
  analysis.rateLimitHeaderNames = [...state.headerNames].filter((h) => /rate|limit|retry/.test(h));
  analysis.redactedKeys = [...redacted];
  analysis.environment = { node: process.version, platform: process.platform, usedApiKey: state.auth === 'key', apiKeyWritten: false };
  const safe = sanitize(analysis);
  await writeJson('analysis.json', safe);
  await ensureDirs();
  await writeFile(path.join(cfg.out, 'REPORT.md'), maskString(buildReport()), 'utf8');
  console.log(`\nDone. ${state.requests} requests. Output folder:\n  ${cfg.out}`);
  console.log('Send back the WHOLE folder (zip it). Files: REPORT.md, analysis.json, requests.jsonl, fixtures/*.json');
}

try { await runAll(); } catch (e) { analysis.errors.push({ section: 'fatal', message: maskString(String(e?.message ?? e)).slice(0, 300) }); console.error(`FATAL: ${e?.message ?? e}`); process.exitCode = 1; }
finally { await finish(); }

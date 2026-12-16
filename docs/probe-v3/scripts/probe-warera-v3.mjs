#!/usr/bin/env node
/**
 * WarEra API probe v3 — READ-ONLY, anonymous, no dependencies. Node >= 20 (target: Node 24 / Windows 11).
 * Extension of probe v2 (same sanitising/fixture/report approach). Closes research items R1,R3-R10 of the Probe v3 plan
 * (+ evidence for D4 build rules and D5 custom government positions). It never renames anything, never writes, never uses a key.
 *
 * Safety:  sequential GET requests; >= --delay ms apart (default 800 ms ~ 75/min); header-driven limiter keeps >= 20% of
 *          `ratelimit-limit` unused (waits for `ratelimit-reset`); STOPS the whole run at the first HTTP 429; per-phase and global
 *          request caps; a scan is reported "complete" ONLY when the procedure's own pagination terminal signal was observed.
 * Usage:   node probe-warera-v3.mjs [--out DIR] [--delay MS] [--max-requests N] [--phases a,b,c] [--citizen-max-pages N] [--no-docs]
 *          node probe-warera-v3.mjs --compare-snapshot <older-output-dir> [--out DIR]     (R7: second damage snapshot, 3-4 requests)
 */
import { mkdir, writeFile, appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const VERSION = '3.0.0';
const argv = process.argv.slice(2);
const kv = {}; const flags = new Set();
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]; if (!a.startsWith('--')) continue;
  const k = a.slice(2); const nx = argv[i + 1];
  if (nx !== undefined && !nx.startsWith('--')) { kv[k] = nx; i++; } else flags.add(k);
}
const ALL_PHASES = ['preflight', 'errors', 'companies', 'citizens', 'census', 'parties', 'units', 'skills', 'damage', 'search', 'batch', 'docs'];
if (flags.has('help') || flags.has('h')) {
  console.log(`node probe-warera-v3.mjs [--out DIR] [--delay MS] [--max-requests N] [--phases ${ALL_PHASES.join(',')}] [--citizen-max-pages N] [--no-docs]\nnode probe-warera-v3.mjs --compare-snapshot <older-output-dir> [--out DIR]`);
  process.exit(0);
}
const num = (v, d) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const cfg = {
  base: (kv.base ?? 'https://api2.warera.io/trpc').replace(/\/+$/, ''),
  out: path.resolve(kv.out ?? path.join('probe-output-v3', stamp)),
  delay: num(kv.delay, 800),
  maxRequests: num(kv['max-requests'], 600),
  citizenPages: num(kv['citizen-max-pages'], 40),
  phases: kv.phases ? kv.phases.split(',').map((s) => s.trim()).filter(Boolean) : null,
  compare: kv['compare-snapshot'] ?? null,
  docs: !flags.has('no-docs'),
};
const ids = {
  country: kv.country ?? '6813b6d546e731854c7ac845',
  user: kv.user ?? '6a5c1e58e6be3b582b0baf3e',
  company: kv.company ?? '6a681e1da0e39dcd5116cdeb',
  party: kv.party ?? '6a79de6975f7e0a849585df8',
  mu: kv.mu ?? '69f562f5747ceee9f38d631d',
};
const OBJID = /^[0-9a-f]{24}$/;

class HaltError extends Error {}
class PhaseCap extends Error {}
const state = { requests: 0, rateLimited: 0, halted: false, haltReason: null, seq: 0, lastAt: 0, consecutiveNet: 0, byPhase: {}, rl: { limit: null, remaining: null, resetAt: 0 }, minRemaining: null, headerNames: new Set(), latencies: [], unexpected: [], limiterWaits: 0 };
const analysis = { tool: VERSION, startedAt: new Date().toISOString(), ids, config: { base: cfg.base, delayMs: cfg.delay, maxRequests: cfg.maxRequests, phases: cfg.phases ?? 'all' }, errors: [], phasesSkipped: [] };
const shared = {}; // data handed between phases
let cur = { phase: 'init', cap: 0, count: 0 };

// ------------------------------------------------------------------ helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** FIX (v2 defect): items may be plain id strings (company.getCompanies) or objects. */
const idOf = (o) => (typeof o === 'string' ? (OBJID.test(o) ? o : null) : isObj(o) ? (o._id ?? o.id ?? null) : null);
const asId = (v) => (typeof v === 'string' ? v : isObj(v) ? idOf(v) : null);
const itemsOf = (d) => (Array.isArray(d) ? d : isObj(d) && Array.isArray(d.items) ? d.items : []);
const unique = (a) => [...new Set(a)];
const evenly = (arr, n) => { if (arr.length <= n) return [...arr]; const o = []; for (let i = 0; i < n; i++) o.push(arr[Math.floor((i * arr.length) / n)]); return o; };
const brief = (v) => (v === null || ['number', 'boolean'].includes(typeof v) ? v : typeof v === 'string' ? (v.length > 60 ? `${v.slice(0, 57)}...` : v) : Array.isArray(v) ? `array(${v.length})` : 'object');
const canon = (v) => JSON.stringify(v, (k, x) => (isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, x[kk]])) : x));
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
function* walk(v, p = '', depth = 0) {
  yield [p, v];
  if (depth > 10) return;
  if (Array.isArray(v)) { for (const x of v.slice(0, 50)) yield* walk(x, `${p}[]`, depth + 1); }
  else if (isObj(v)) { for (const k of Object.keys(v)) yield* walk(v[k], p ? `${p}.${k}` : k, depth + 1); }
}
function shapeOf(v, max = 300) {
  const seen = new Map();
  for (const [p, x] of walk(v)) { if (!p) continue; const t = x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x; const pv = seen.get(p); if (!pv) seen.set(p, new Set([t])); else pv.add(t); if (seen.size >= max) break; }
  return [...seen].map(([k, t]) => `${k}: ${[...t].join('|')}`);
}
function decodeCursor(c) {
  if (typeof c !== 'string') return null;
  const m = /^v2\.(.+)$/.exec(c); if (!m) return { format: 'unknown', length: c.length };
  try { return { format: 'v2.base64url(JSON)', decoded: JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) }; } catch { return { format: 'v2.<undecodable>' }; }
}

// ------------------------------------------------------------------ sanitising (narrow: exact secret-like key names only; technical fields stay visible)
const SECRET_KEY = /^(api[-_]?key|token|access[-_]?token|refresh[-_]?token|secret|password|passwordhash|cookie|authorization|jwt|email|e-?mail|discordurl|discordid|steamid|googleid|telegramid|twitter|facebook|phone|ipaddress|ip)$/i;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const maskString = (s) => s.replace(JWT, '[REDACTED_JWT]').replace(EMAIL, '[REDACTED_EMAIL]');
function sanitize(v, key = '') {
  if (key && SECRET_KEY.test(key) && v !== null && typeof v !== 'boolean' && typeof v !== 'number') return '[REDACTED]';
  if (typeof v === 'string') return maskString(v);
  if (Array.isArray(v)) return v.map((x) => sanitize(x));
  if (isObj(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = sanitize(v[k], k); return o; }
  return v;
}

// ------------------------------------------------------------------ output
let dirsReady = false;
async function ensureDirs() { if (!dirsReady) { for (const d of ['fixtures', 'datasets']) await mkdir(path.join(cfg.out, d), { recursive: true }); dirsReady = true; } }
async function writeJson(rel, obj) { await ensureDirs(); await writeFile(path.join(cfg.out, rel), JSON.stringify(sanitize(obj), null, 2), 'utf8'); }
async function logLine(o) { await ensureDirs(); await appendFile(path.join(cfg.out, 'requests.jsonl'), `${JSON.stringify(o)}\n`, 'utf8'); }
async function writeFixture(fx) {
  const name = `${String(++state.seq).padStart(3, '0')}_${fx.proc}__${fx.label}`.replace(/[^A-Za-z0-9_.-]/g, '_');
  let text = JSON.stringify(fx, null, 2);
  if (text.length > 1_500_000) text = JSON.stringify({ ...fx, response: { ...fx.response, body: { truncated: true, sizeChars: text.length, shape: shapeOf(fx.response.body, 200) } } }, null, 2);
  await ensureDirs(); await writeFile(path.join(cfg.out, 'fixtures', `${name}.json`), text, 'utf8');
}
const writeDataset = (name, obj) => writeJson(`datasets/${name}.json`, obj);

// ------------------------------------------------------------------ HTTP with shared header-driven limiter
const HEADER_DROP = /^(set-cookie|cookie|authorization)$/i;
async function httpOnce({ url, headers }) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(25_000) });
    const text = await res.text(); const h = {};
    for (const [k, v] of res.headers) { state.headerNames.add(k.toLowerCase()); if (!HEADER_DROP.test(k)) h[k.toLowerCase()] = maskString(v); }
    return { status: res.status, headers: h, text, ms: Date.now() - t0 };
  } catch (e) { return { status: 0, headers: {}, text: '', ms: Date.now() - t0, networkError: maskString(`${e?.name ?? 'Error'}: ${e?.message ?? e}`).slice(0, 300) }; }
}
async function request(spec, tag, { counted = true, useLimiter = true } = {}) {
  if (state.halted) throw new HaltError(state.haltReason);
  if (state.requests >= cfg.maxRequests) throw new HaltError(`global request budget exhausted (${cfg.maxRequests})`);
  if (counted && cur.cap && cur.count >= cur.cap) throw new PhaseCap(cur.phase);
  const rl = state.rl;
  if (useLimiter && rl.limit && rl.remaining !== null && rl.remaining <= Math.ceil(rl.limit * 0.2) && Date.now() < rl.resetAt) {
    state.limiterWaits++; await sleep(rl.resetAt - Date.now() + 500); rl.remaining = null;
  }
  const wait = state.lastAt + cfg.delay - Date.now(); if (wait > 0) await sleep(wait);
  state.lastAt = Date.now(); state.requests++; cur.count++;
  const r = await httpOnce(spec);
  state.latencies.push(r.ms);
  if (useLimiter) {
    const lim = Number(r.headers['ratelimit-limit']); const rem = Number(r.headers['ratelimit-remaining']); const rst = Number(r.headers['ratelimit-reset']);
    if (Number.isFinite(lim)) rl.limit = lim;
    if (Number.isFinite(rem)) { rl.remaining = rem; state.minRemaining = state.minRemaining === null ? rem : Math.min(state.minRemaining, rem); }
    if (Number.isFinite(rst)) rl.resetAt = Date.now() + rst * 1000;
  }
  state.consecutiveNet = r.status === 0 ? state.consecutiveNet + 1 : 0;
  await logLine({ n: state.requests, phase: cur.phase, tag, status: r.status, ms: r.ms, bytes: r.text.length, remaining: r.headers['ratelimit-remaining'], reset: r.headers['ratelimit-reset'], limit: r.headers['ratelimit-limit'], retryAfter: r.headers['retry-after'], err: r.networkError });
  if (r.status === 429) {
    state.rateLimited++; state.halted = true; state.haltReason = `HTTP 429 received during ${cur.phase} (${tag}); retry-after=${r.headers['retry-after'] ?? 'n/a'}; run stopped on purpose`;
    analysis.rateLimit429 = { phase: cur.phase, tag, headers: r.headers, body: maskString(r.text.slice(0, 500)), at: new Date().toISOString() };
  }
  if (state.consecutiveNet >= 5) { state.halted = true; state.haltReason = '5 consecutive network failures'; }
  return r;
}

// ------------------------------------------------------------------ tRPC (GET, plain JSON input — the format verified in v2)
const buildUrl = (proc, input) => `${cfg.base}/${proc}${input !== undefined ? `?input=${encodeURIComponent(JSON.stringify(input))}` : ''}`;
function errInfo(e) {
  const x = isObj(e) && isObj(e.json) ? e.json : e;
  if (!isObj(x)) return { message: String(x).slice(0, 200) };
  return { message: typeof x.message === 'string' ? maskString(x.message).slice(0, 600) : undefined, code: x.code, httpStatus: x.data?.httpStatus, trpcCode: x.data?.code, path: x.data?.path };
}
function unwrapOne(j) {
  if (isObj(j)) {
    if (j.error !== undefined && j.result === undefined) return { envelope: 'trpc-error', error: errInfo(j.error) };
    if (isObj(j.result) && j.result.data !== undefined) { let d = j.result.data; let env = 'trpc'; if (isObj(d) && 'json' in d && Object.keys(d).every((k) => k === 'json' || k === 'meta')) { d = d.json; env = 'trpc+superjson'; } return { envelope: env, data: d }; }
  }
  return { envelope: 'bare', data: j };
}
function parseBody(text) { if (!text) return { parsed: false }; try { const json = JSON.parse(text); return { parsed: true, json, ...(Array.isArray(json) ? { envelope: 'batch' } : unwrapOne(json)) }; } catch { return { parsed: false }; } }

/** expect: statuses that are *deliberate* in an error probe (anything else non-2xx is logged as unexpected). */
async function call(proc, input, { label = 'main', save = true, expect = [] } = {}) {
  const spec = { url: buildUrl(proc, input), headers: { accept: 'application/json' } };
  const r = await request(spec, `${proc}:${label}`);
  const u = parseBody(r.text);
  const ok = r.status >= 200 && r.status < 300 && u.parsed && !u.error && u.data !== undefined;
  if (!ok && !expect.includes(r.status)) state.unexpected.push({ phase: cur.phase, proc, label, status: r.status, error: u.error?.message ?? r.networkError ?? null });
  const fixture = { tool: VERSION, proc, label, capturedAt: new Date().toISOString(), request: { method: 'GET', path: spec.url.replace(cfg.base, ''), input }, response: { status: r.status, headers: r.headers, envelope: u.envelope ?? null, ms: r.ms, networkError: r.networkError, body: u.parsed ? u.json : maskString(r.text.slice(0, 2000)) } };
  if (save) await writeFixture(sanitize(fixture));
  return { ok, status: r.status, data: u.data, error: u.error ?? (r.networkError ? { message: r.networkError } : undefined), envelope: u.envelope, headers: r.headers, ms: r.ms };
}
/** tRPC batch: /proc1,proc2?batch=1&input={"0":..,"1":..}. Cost per batch is MEASURED (R9), not assumed. */
async function batchCall(items, label) {
  const url = `${cfg.base}/${items.map((i) => i.proc).join(',')}?batch=1&input=${encodeURIComponent(JSON.stringify(Object.fromEntries(items.map((it, i) => [i, it.input]))))}`;
  const r = await request({ url, headers: { accept: 'application/json' } }, `batch:${label}`);
  const u = parseBody(r.text);
  const results = Array.isArray(u.json) ? u.json.map((x) => { const o = unwrapOne(x); return { ok: o.error === undefined, error: o.error, dataType: Array.isArray(o.data) ? 'array' : o.data === null ? 'null' : typeof o.data, id: isObj(o.data) ? o.data._id : undefined }; }) : null;
  return { status: r.status, headers: r.headers, results, isArray: Array.isArray(u.json), bodySnippet: Array.isArray(u.json) ? undefined : maskString(r.text.slice(0, 400)) };
}

// ------------------------------------------------------------------ pagination adapter (per-procedure; "complete" only on an observed terminal signal)
async function cursorWalk(proc, base, { limitKey = 'limit', limit = 100, cursorKey = 'cursor', outKey = 'nextCursor', maxPages = 10, label, saveFirst = 2 }) {
  const pages = []; const items = []; const seen = new Set(); let cursor; let stop = '';
  for (let n = 1; ; n++) {
    const input = { ...base, [limitKey]: limit }; if (cursor !== undefined) input[cursorKey] = cursor;
    const r = await call(proc, input, { label: `${label}_p${String(n).padStart(3, '0')}`, save: n <= saveFirst });
    if (!r.ok) { pages.push({ n, failed: true, status: r.status, error: r.error }); stop = `request_failed(${r.status})`; break; }
    const its = itemsOf(r.data); const hasKey = isObj(r.data) && outKey in r.data; const c = isObj(r.data) ? r.data[outKey] : undefined; const present = typeof c === 'string' && c.length > 0;
    pages.push({ n, count: its.length, topKeys: isObj(r.data) ? Object.keys(r.data) : '(array)', hasCursorKey: hasKey, cursorPresent: present, cursorDecoded: n === 1 && present ? decodeCursor(c) : undefined });
    items.push(...its);
    if (!present) { stop = hasKey ? 'cursor_null_or_empty' : 'cursor_key_absent'; break; }
    if (seen.has(c)) { stop = 'cursor_loop'; break; }
    seen.add(c); cursor = c;
    if (n >= maxPages) { stop = 'max_pages_reached'; break; }
  }
  const terminal = ['cursor_null_or_empty', 'cursor_key_absent'].includes(stop);
  const cursorSeenEarlier = pages.slice(0, -1).some((p) => p.cursorPresent);
  const ids_ = items.map(asId).filter(Boolean);
  return {
    proc, base, limit, pages: pages.length, itemsCollected: items.length, uniqueIds: unique(ids_).length, duplicates: ids_.length - unique(ids_).length, stop,
    completeness: terminal && cursorSeenEarlier ? 'PROVEN (cursor present on earlier pages, absent/null on the last)' : terminal ? 'UNPROVEN (no cursor was ever returned: a short single page is NOT proof of completeness)' : 'PARTIAL',
    lastPageFull: pages.length ? pages[pages.length - 1].count >= limit : null, pageSummaries: pages, items,
  };
}
const stripItems = ({ items, ...rest }) => rest;

async function phase(name, cap, fn) {
  if (cfg.phases && !cfg.phases.includes(name)) { analysis.phasesSkipped.push(name); return; }
  console.log(`> ${name} (cap ${cap})`);
  cur = { phase: name, cap, count: 0 }; const out = {}; analysis[name] = out; const t0 = Date.now();
  try { await fn(out); }
  catch (e) {
    if (e instanceof PhaseCap) { out.budgetExhausted = true; console.error(`  ! ${name}: phase cap reached - results are PARTIAL`); }
    else if (e instanceof HaltError) { out.halted = e.message; throw e; }
    else { out.error = maskString(String(e?.stack ?? e)).slice(0, 600); analysis.errors.push({ phase: name, message: out.error }); console.error(`  ! ${name}: ${e?.message ?? e}`); }
  } finally { out.requests = cur.count; out.seconds = Math.round((Date.now() - t0) / 1000); state.byPhase[name] = cur.count; await flush(); }
}

// ------------------------------------------------------------------ profile helpers (D4 evidence)
const BUILD_KEY = /build|archetype|classif|specializ|specialis|playstyle|^class$|^path$|^focus$/i;
function rememberProfile(raw) {
  if (!isObj(raw) || typeof raw._id !== 'string') return;
  shared.profiles ??= new Map(); shared.buildKeyPaths ??= new Set();
  for (const [p] of walk(raw)) { const last = p.split('.').pop().replace(/\[\]/g, ''); if (p && BUILD_KEY.test(last) ) shared.buildKeyPaths.add(p); }
  const sk = isObj(raw.skills) ? Object.fromEntries(Object.entries(raw.skills).map(([k, s]) => [k, isObj(s) ? { level: s.level, value: s.value, total: s.total, prestige: s.prestige, keys: Object.keys(s) } : s])) : null;
  shared.profiles.set(raw._id, { id: raw._id, country: raw.country, region: raw.region, location: raw.location, party: raw.party, mu: raw.mu, isActive: raw.isActive, createdAt: raw.createdAt, leveling: raw.leveling, skills: sk, skillsExpiration: raw.skillsExpiration, skillVersion: raw.skillVersion, lastSkillsResetAt: raw.dates?.lastSkillsResetAt, presidentOf: raw.infos?.presidentOf, congressMemberOf: raw.infos?.congressMemberOf, damagesCount: raw.stats?.damagesCount, militaryRank: raw.militaryRank });
}
async function rankingRows() {
  if (shared.rankingRows) return shared.rankingRows;
  const r = await call('ranking.getRankingPage', { rankingType: 'userDamages', limit: 100 }, { label: 'sample_userDamages' });
  shared.rankingRows = r.ok ? itemsOf(r.data) : []; shared.rankingMeta = r.ok && isObj(r.data) ? r.data.ranking : null;
  return shared.rankingRows;
}

// ================================================================== PHASES
async function runAll() {
  console.log(`WarEra probe ${VERSION} -> ${cfg.out}\n  base=${cfg.base} delay=${cfg.delay}ms global budget=${cfg.maxRequests} (anonymous, GET only; stops at first 429)`);
  await ensureDirs();
  if (cfg.compare) return compareSnapshot();

  // ---------- preflight
  await phase('preflight', 6, async (out) => {
    const lite = await call('user.getUserLite', { userId: ids.user }, { label: 'preflight' });
    shared.username = lite.ok && isObj(lite.data) ? lite.data.username : null;
    out.liteOk = lite.ok; out.usernameCaptured = !!shared.username; out.rateLimitHeaders = Object.fromEntries(Object.entries(lite.headers).filter(([k]) => /ratelimit|retry|cache|age|etag/.test(k)));
    const all = await call('country.getAllCountries', undefined, { label: 'allCountries', save: false });
    shared.countries = all.ok ? itemsOf(all.data) : [];
    out.countries = { ok: all.ok, count: shared.countries.length, containsEgypt: shared.countries.some((c) => idOf(c) === ids.country), sizeBytesApprox: all.ok ? JSON.stringify(all.data).length : null };
    if (!shared.countries.length) throw new HaltError('country.getAllCountries returned nothing - cannot continue (census needs the id list)');
  });

  // ---------- R10 error taxonomy for unknown entities
  await phase('errors', 26, async (out) => {
    const NX = '000000000000000000000000'; const BAD = 'not-an-id'; const rows = [];
    const probes = [
      ['user.getUserLite', { userId: NX }, 'nonexistent'], ['user.getUserById', { userId: NX }, 'nonexistent'], ['user.getUserSkills', { userId: NX }, 'nonexistent'],
      ['company.getById', { companyId: NX }, 'nonexistent'], ['manager.getByCompanyId', { companyId: NX }, 'nonexistent'], ['party.getById', { partyId: NX }, 'nonexistent'],
      ['mu.getById', { muId: NX }, 'nonexistent'], ['country.getCountryById', { countryId: NX }, 'nonexistent'], ['government.getByCountryId', { countryId: NX }, 'nonexistent'],
      ['company.getCompanies', { userId: NX, perPage: 10 }, 'nonexistent_user'], ['user.getUserLite', { userId: BAD }, 'malformed'], ['company.getById', { companyId: BAD }, 'malformed'],
      ['party.getById', { partyId: BAD }, 'malformed'], ['mu.getById', { muId: BAD }, 'malformed'], ['country.getCountryById', { countryId: BAD }, 'malformed'],
      ['zzz.notARealProcedure', { a: 1 }, 'unknown_procedure'],
    ];
    for (const [proc, input, label] of probes) {
      const r = await call(proc, input, { label, expect: [400, 404, 500] });
      rows.push({ proc, label, status: r.status, ok: r.ok, dataIsNull: r.ok ? r.data === null : undefined, error: r.error });
    }
    out.rows = rows;
    // zod validation messages usually list valid enum values / maxima: use them instead of guessing
    const rt = await call('ranking.getRankingPage', { rankingType: '__probe__', limit: 1 }, { label: 'invalid_rankingType', expect: [400, 500] });
    out.rankingTypeValidation = { status: rt.status, message: rt.error?.message };
    shared.rankingTypes = unique([...(rt.error?.message ?? '').matchAll(/'([A-Za-z]+)'|"([A-Za-z]+)"/g)].map((m) => m[1] ?? m[2]));
    out.rankingTypesParsedFromError = shared.rankingTypes;
    const lim = [['user.getUsersByCountry', { countryId: ids.country, limit: 101 }, 'limit101'], ['mu.getManyPaginated', { limit: 101 }, 'limit101'], ['party.getManyPaginated', { countryId: ids.country, limit: 101 }, 'limit101']];
    out.limitProbes = [];
    for (const [proc, input, label] of lim) { const r = await call(proc, input, { label, save: false, expect: [400, 500] }); out.limitProbes.push({ proc, status: r.status, ok: r.ok, itemsReturned: r.ok ? itemsOf(r.data).length : null, message: r.error?.message }); }
    const pp = await call('company.getCompanies', { userId: ids.user, perPage: 101 }, { label: 'perPage101', save: false, expect: [400, 500] });
    out.limitProbes.push({ proc: 'company.getCompanies', status: pp.status, ok: pp.ok, itemsReturned: pp.ok ? itemsOf(pp.data).length : null, message: pp.error?.message });
  });

  // ---------- R1 companies
  await phase('companies', 150, async (out) => {
    const base = { userId: ids.user }; const variants = {}; let data3 = null;
    for (const [label, input] of [['default', base], ['perPage3', { ...base, perPage: 3 }], ['perPage100', { ...base, perPage: 100 }]]) {
      const r = await call('company.getCompanies', input, { label });
      if (label === 'perPage3') data3 = r.data;
      variants[label] = { status: r.status, ok: r.ok, topKeys: isObj(r.data) ? Object.keys(r.data) : Array.isArray(r.data) ? '(root array)' : typeof r.data, count: itemsOf(r.data).length, itemTypes: unique(itemsOf(r.data).map((x) => typeof x)), ids: itemsOf(r.data).map(asId), error: r.error };
    }
    out.variants = variants;
    const p1 = variants.perPage3.ids ?? []; const full = variants.perPage100.ids ?? [];
    const cKey = isObj(data3) ? Object.keys(data3).find((k) => /cursor/i.test(k)) : null;
    const tries = [];
    if (cKey && data3[cKey]) tries.push(['cursor_from_response', { ...base, perPage: 3, cursor: data3[cKey] }]);
    if (p1.length) tries.push(['cursor_lastId', { ...base, perPage: 3, cursor: p1[p1.length - 1] }]);
    tries.push(['page2', { ...base, perPage: 3, page: 2 }], ['offset3', { ...base, perPage: 3, offset: 3 }]);
    out.secondPageAttempts = [];
    for (const [label, input] of tries) {
      const r = await call('company.getCompanies', input, { label, save: false, expect: [400, 500] }); const got = itemsOf(r.data).map(asId);
      out.secondPageAttempts.push({ label, status: r.status, ok: r.ok, count: got.length, identicalToPage1: canon(got) === canon(p1), overlapsPage1: got.some((x) => p1.includes(x)), differentItems: got.some((x) => !p1.includes(x)), error: r.error?.message });
    }
    out.paginationConclusionHint = 'perPage is honoured iff variants.perPage3.count===3 (and <perPage100.count). A parameter is a working pagination mechanism only if its attempt returns DIFFERENT items that are all members of perPage100.ids.';

    const dataset = []; const own = { checked: 0, equalsQueried: 0, differing: [], failed: 0 }; const mgr = { checked: 0, nonNull: 0, shapes: [] };
    const checkCompany = async (cid, queried, withManager) => {
      const r = await call('company.getById', { companyId: cid }, { label: `byId_${cid.slice(-6)}`, save: false, expect: [404] });
      if (!r.ok) { own.failed++; dataset.push({ companyId: cid, queried, status: r.status, error: r.error }); return; }
      own.checked++; const owner = asId(r.data.user); if (owner === queried) own.equalsQueried++; else own.differing.push({ companyId: cid, queried, owner });
      dataset.push({ companyId: cid, queried, ownerField: r.data.user, ownerEqualsQueried: owner === queried, name: r.data.name, region: r.data.region, isFull: r.data.isFull, updatedAt: r.data.updatedAt, keys: Object.keys(r.data) });
      if (withManager) { const m = await call('manager.getByCompanyId', { companyId: cid }, { label: `mgr_${cid.slice(-6)}`, save: false }); mgr.checked++; if (m.ok && m.data !== null) { mgr.nonNull++; if (mgr.shapes.length < 3) mgr.shapes.push(shapeOf(m.data, 40)); dataset.push({ managerOf: cid, manager: m.data }); } }
    };
    for (const cid of full) await checkCompany(cid, ids.user, true);
    out.testPlayer = { listed: full.length, listContainsTestCompany: full.includes(ids.company), duplicatesInList: full.length - unique(full).length, allValidObjectIds: full.every((x) => OBJID.test(x)) };

    const rows = await rankingRows(); const sample = evenly(rows.map((r) => r.user).filter((u) => typeof u === 'string' && u !== ids.user), 25);
    const counts = [];
    for (const u of sample) { const r = await call('company.getCompanies', { userId: u, perPage: 100 }, { label: 'sampleList', save: false }); counts.push({ user: u, ok: r.ok, count: itemsOf(r.data).length, ids: itemsOf(r.data).map(asId).filter(Boolean), topKeys: isObj(r.data) ? Object.keys(r.data) : null }); }
    out.sampleOwners = { users: counts.length, countDistribution: counts.map((c) => c.count), maxCount: Math.max(0, ...counts.map((c) => c.count)), anyListHitPerPage100: counts.some((c) => c.count >= 100), extraTopKeysSeen: unique(counts.flatMap((c) => (c.topKeys ?? []).filter((k) => k !== 'items'))) };
    for (const c of [...counts].sort((a, b) => b.count - a.count).slice(0, 4)) for (const cid of c.ids.slice(0, 8)) await checkCompany(cid, c.user, mgr.checked < 24);
    out.ownershipChecks = own; out.managers = mgr;
    out.ownershipVerdict = own.differing.length === 0 ? `all ${own.equalsQueried}/${own.checked} getById.user equal the queried user (managed companies were NOT observed in listings)` : `FOUND ${own.differing.length} listed companies whose getById.user != queried user -> listing can include non-owned companies`;
    // freshness of getById
    const f1 = await call('company.getById', { companyId: ids.company }, { label: 'fresh_1', save: false }); const f2 = await call('company.getById', { companyId: ids.company }, { label: 'fresh_2', save: false });
    const pick = (h) => ({ 'cache-control': h['cache-control'], age: h.age, etag: h.etag, 'cf-cache-status': h['cf-cache-status'] });
    out.freshness = { first: { updatedAt: f1.data?.updatedAt, ...pick(f1.headers) }, second: { updatedAt: f2.data?.updatedAt, ...pick(f2.headers) }, namesEqual: f1.data?.name === f2.data?.name };
    await writeDataset('companies_getById', dataset);
  });

  // ---------- R3 citizens (full walk) + citizenship semantics
  await phase('citizens', cfg.citizenPages + 40, async (out) => {
    const c = await call('country.getCountryById', { countryId: ids.country }, { label: 'egypt', save: false });
    out.countryNumbers = c.ok ? { currentPopulation: c.data.currentPopulation, activePopulationRanking: c.data.rankings?.countryActivePopulation?.value } : null;
    const walk_ = await cursorWalk('user.getUsersByCountry', { countryId: ids.country }, { limit: 100, maxPages: cfg.citizenPages, label: 'citizens', saveFirst: 2 });
    shared.citizenItems = walk_.items; out.walk = stripItems(walk_);
    const times = walk_.items.map((x) => Date.parse(x.createdAt)).filter(Number.isFinite);
    out.order = { descendingByCreatedAt: times.every((t, i) => i === 0 || t <= times[i - 1]), ascendingByCreatedAt: times.every((t, i) => i === 0 || t >= times[i - 1]), first: walk_.items[0]?.createdAt, last: walk_.items[walk_.items.length - 1]?.createdAt };
    out.testUserInList = walk_.items.some((x) => idOf(x) === ids.user);
    out.testUserVerdict = out.testUserInList ? 'present' : walk_.completeness.startsWith('PROVEN') ? 'ABSENT from a proven-complete scan' : 'not found, but scan is not proven complete -> inconclusive';
    out.sizeVsCountryNumbers = { collected: walk_.uniqueIds, ...out.countryNumbers };
    await writeDataset('egypt_citizens_ids', walk_.items.map((x) => ({ _id: x._id, createdAt: x.createdAt })));
    // spot-check full profiles (also feeds the skills/D4 phase)
    const sample = evenly(unique(walk_.items.map(idOf).filter(Boolean)), 20); const rows = [];
    for (const id of sample) {
      const r = await call('user.getUserById', { userId: id }, { label: 'spot', save: false, expect: [404] });
      if (r.ok && isObj(r.data)) { rememberProfile(r.data); rows.push({ id, country: r.data.country, countryIsEgypt: r.data.country === ids.country, region: r.data.region, location: r.data.location, party: r.data.party ?? null, mu: r.data.mu ?? null, isActive: r.data.isActive }); }
      else rows.push({ id, status: r.status, error: r.error?.message });
    }
    out.spotChecks = { requested: sample.length, ok: rows.filter((x) => x.country !== undefined).length, countryIsEgypt: rows.filter((x) => x.countryIsEgypt).length, notEgypt: rows.filter((x) => x.country !== undefined && !x.countryIsEgypt), distinctRegions: unique(rows.map((x) => x.region).filter(Boolean)).length, regionLocationDiffer: rows.filter((x) => x.region && x.location && x.region !== x.location).length, rows };
    out.citizenshipVsResidenceNote = 'Profile exposes `country`, `region`, `location`. Only `country` is a country id; whether it means citizenship (vs residence) is decided from this evidence + docs, not assumed.';
  });

  // ---------- R4 government census (all countries) — standard vs custom positions
  await phase('census', 200, async (out) => {
    const list = shared.countries; const rows = []; const failures = [];
    for (const c of list) {
      const cid = idOf(c); if (!cid) continue;
      const r = await call('government.getByCountryId', { countryId: cid }, { label: 'census', save: false, expect: [404] });
      if (r.ok && isObj(r.data)) rows.push({ countryId: cid, name: c.name, code: c.code, government: r.data });
      else failures.push({ countryId: cid, name: c.name, status: r.status, error: r.error?.message });
    }
    const titles = {}; const pairs = {}; const minKeys = {}; const topKeys = {}; const ctKeys = {}; let noPres = 0; let noVp = 0; let dupTitleCountries = 0; let dupPairCountries = 0; let multiPos = 0; let ministersNotArray = 0; const rightsAll = new Set();
    for (const { government: g } of rows) {
      for (const k of Object.keys(g)) topKeys[k] = (topKeys[k] ?? 0) + 1;
      if (!g.president) noPres++; if (!g.vicePresident) noVp++;
      if (isObj(g.customTitles)) for (const [k, v] of Object.entries(g.customTitles)) { ctKeys[k] = ctKeys[k] ?? { count: 0, nonEmpty: 0 }; ctKeys[k].count++; if (v) ctKeys[k].nonEmpty++; }
      if (!Array.isArray(g.ministers)) { ministersNotArray++; continue; }
      const seenT = {}; const seenP = {}; const holders = {};
      for (const m of g.ministers) {
        for (const k of Object.keys(m)) minKeys[k] = (minKeys[k] ?? 0) + 1;
        const t = String(m.title); const p = `${t}||${m.customTitle ?? ''}`;
        const e = (titles[t] ??= { count: 0, withCustomTitle: 0, countries: new Set(), customTitleSamples: new Set(), rightsSignatures: {} });
        e.count++; e.countries.add(g.country); if (m.customTitle) { e.withCustomTitle++; if (e.customTitleSamples.size < 12) e.customTitleSamples.add(m.customTitle); }
        const rs = canon([...(m.rights ?? [])].sort()); e.rightsSignatures[rs] = (e.rightsSignatures[rs] ?? 0) + 1; (m.rights ?? []).forEach((x) => rightsAll.add(x));
        seenT[t] = (seenT[t] ?? 0) + 1; seenP[p] = (seenP[p] ?? 0) + 1; holders[m.user] = (holders[m.user] ?? 0) + 1; pairs[p] = (pairs[p] ?? 0) + 1;
      }
      if (Object.values(seenT).some((n) => n > 1)) dupTitleCountries++; if (Object.values(seenP).some((n) => n > 1)) dupPairCountries++; if (Object.values(holders).some((n) => n > 1)) multiPos++;
    }
    out.coverage = { countriesRequested: list.length, governmentsOk: rows.length, failed: failures.length, failures: failures.slice(0, 30), allGovernmentsRetrieved: failures.length === 0 && rows.length === list.length, governmentCountryMatchesRequest: rows.every((r) => r.government.country === r.countryId) };
    out.topLevelKeyFrequency = topKeys; out.ministerKeyFrequency = minKeys; out.customTitlesKeys = ctKeys;
    out.presidentMissingCountries = noPres; out.vicePresidentMissingCountries = noVp; out.ministersNotArray = ministersNotArray;
    out.titleValues = Object.fromEntries(Object.entries(titles).sort((a, b) => b[1].count - a[1].count).map(([t, e]) => [t, { count: e.count, countries: e.countries.size, withCustomTitle: e.withCustomTitle, customTitleSamples: [...e.customTitleSamples], distinctRightsSets: Object.keys(e.rightsSignatures).length, topRightsSet: Object.entries(e.rightsSignatures).sort((a, b) => b[1] - a[1])[0] }]));
    out.titleCustomTitlePairsTop = Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 60);
    out.collisionEvidence = { countriesWithRepeatedTitle: dupTitleCountries, countriesWithRepeatedTitleAndCustomTitle: dupPairCountries, countriesWhereOneUserHoldsSeveralPositions: multiPos };
    out.allRightsValuesSeen = [...rightsAll].sort();
    out.caveat = 'This census lists the title values OBSERVED at probe time in 181 governments. It is NOT an exhaustive list of possible/custom positions; custom positions must be discovered per country from live government data (design D5).';
    await writeDataset('government_census', rows);
  });

  // ---------- R5 party invariants
  await phase('parties', 60, async (out) => {
    const byPop = [...shared.countries].filter((c) => idOf(c) !== ids.country).sort((a, b) => (Number(b.currentPopulation) || 0) - (Number(a.currentPopulation) || 0)).slice(0, 3);
    const targets = [{ id: ids.country, name: 'Egypt' }, ...byPop.map((c) => ({ id: idOf(c), name: c.name }))]; const all = []; out.lists = [];
    for (const t of targets) {
      const w = await cursorWalk('party.getManyPaginated', { countryId: t.id }, { limit: 100, maxPages: 3, label: `parties_${t.name}`.replace(/\W/g, '_'), saveFirst: t.id === ids.country ? 1 : 0 });
      out.lists.push({ country: t.name, ...stripItems(w) }); for (const p of w.items) if (isObj(p)) all.push({ ...p, __country: t.id });
    }
    const inv = { parties: all.length, leaderAbsent: 0, treasurerAbsent: 0, leaderInMembers: 0, leaderNotInMembers: [], treasurerInMembers: 0, treasurerNotInMembers: [], councilSubsetOfMembers: 0, councilNotSubset: [], leaderInCouncil: 0, treasurerInCouncil: 0, duplicateMembersWithinParty: 0, emptyMembers: 0, congressListShapes: {}, congressListSubsetOfMembers: 0, congressListNotSubset: 0, memberTypeStrings: true };
    const byCountryUser = {};
    for (const p of all) {
      const mem = Array.isArray(p.members) ? p.members : []; if (mem.some((x) => typeof x !== 'string')) inv.memberTypeStrings = false; if (!mem.length) inv.emptyMembers++;
      if (unique(mem).length !== mem.length) inv.duplicateMembersWithinParty++;
      const council = Array.isArray(p.councilMembers) ? p.councilMembers : [];
      if (!p.leader) inv.leaderAbsent++; else if (mem.includes(p.leader)) inv.leaderInMembers++; else inv.leaderNotInMembers.push({ party: p._id, leader: p.leader });
      if (!p.treasurer) inv.treasurerAbsent++; else if (mem.includes(p.treasurer)) inv.treasurerInMembers++; else inv.treasurerNotInMembers.push({ party: p._id, treasurer: p.treasurer });
      if (council.every((x) => mem.includes(x))) inv.councilSubsetOfMembers++; else inv.councilNotSubset.push({ party: p._id, outside: council.filter((x) => !mem.includes(x)) });
      if (p.leader && council.includes(p.leader)) inv.leaderInCouncil++; if (p.treasurer && council.includes(p.treasurer)) inv.treasurerInCouncil++;
      const cl = Array.isArray(p.congressList) ? p.congressList : null; const sh = cl ? `array(${cl.length ? (isObj(cl[0]) ? `object{${Object.keys(cl[0]).join(',')}}` : typeof cl[0]) : 'empty'})` : typeof p.congressList; inv.congressListShapes[sh] = (inv.congressListShapes[sh] ?? 0) + 1;
      if (cl) { const cids = cl.map((x) => (typeof x === 'string' ? x : asId(x.user) ?? asId(x))).filter(Boolean); if (cids.every((x) => mem.includes(x))) inv.congressListSubsetOfMembers++; else inv.congressListNotSubset++; }
      for (const m of mem) { const k = `${p.__country}:${m}`; (byCountryUser[k] ??= []).push(p._id); }
    }
    inv.usersInMoreThanOnePartyOfSameCountry = Object.entries(byCountryUser).filter(([, v]) => v.length > 1).slice(0, 20).map(([k, v]) => ({ key: k, parties: v })); inv.usersInMoreThanOneParty_count = Object.values(byCountryUser).filter((v) => v.length > 1).length;
    out.invariants = inv;
    // inactive ids (re-confirm: activity flag, not membership)
    const inactive = { checked: 0, allSubsetOfMembers: 0, notSubset: [], countsWithIds: 0 };
    for (const p of all.slice(0, 30)) { const r = await call('party.getInactiveMemberIds', { partyId: p._id }, { label: 'inactive', save: false }); if (!r.ok) continue; inactive.checked++; const arr = Array.isArray(r.data) ? r.data : []; if (arr.length) inactive.countsWithIds++; if (arr.every((x) => (p.members ?? []).includes(x))) inactive.allSubsetOfMembers++; else inactive.notSubset.push({ party: p._id, outside: arr.filter((x) => !(p.members ?? []).includes(x)).slice(0, 5) }); }
    out.inactiveIds = inactive;
    const eq = []; for (const p of all.filter((x) => x.__country === ids.country).slice(0, 2)) { const r = await call('party.getById', { partyId: p._id }, { label: 'listVsGetById', save: false }); const { __country, ...rest } = p; eq.push({ party: p._id, getByIdEqualsListItem: r.ok ? canon(r.data) === canon(rest) : null }); }
    out.listItemEqualsGetById = eq;
  });

  // ---------- R6 military units
  await phase('units', 60, async (out) => {
    const m = await call('mu.getById', { muId: ids.mu }, { label: 'testMu' }); const owner = m.ok ? asId(m.data.user) : null; const commanders = m.ok ? m.data.roles?.commanders ?? [] : [];
    const w = await cursorWalk('mu.getManyPaginated', {}, { limit: 100, maxPages: 6, label: 'units_all', saveFirst: 1 });
    out.unfilteredWalk = stripItems(w); const units = new Map(); for (const u of w.items) if (isObj(u) && u._id) units.set(u._id, u);
    const eg = await call('mu.getManyPaginated', { countryId: ids.country, limit: 100 }, { label: 'countryId_param', save: false, expect: [400] });
    const egItems = itemsOf(eg.data); out.countryIdParam = { status: eg.status, ok: eg.ok, count: egItems.length, allCountryEqualsEgypt: egItems.length ? egItems.every((x) => x.country === ids.country) : null, sameIdsAsUnfilteredFirstPage: canon(egItems.map(idOf)) === canon(w.items.slice(0, egItems.length).map(idOf)), verdict: 'filter honoured only if allCountryEqualsEgypt===true AND not sameIdsAsUnfilteredFirstPage' };
    for (const u of egItems) if (isObj(u)) units.set(u._id, u);
    const kem = await call('mu.getManyPaginated', { search: 'Kemet', limit: 20 }, { label: 'search_Kemet', save: false }); const kemL = await call('mu.getManyPaginated', { search: 'kemet', limit: 20 }, { label: 'search_kemet', save: false });
    out.search = { upper: { ok: kem.ok, count: itemsOf(kem.data).length, hasTestMu: itemsOf(kem.data).some((x) => idOf(x) === ids.mu) }, lower: { ok: kemL.ok, count: itemsOf(kemL.data).length, hasTestMu: itemsOf(kemL.data).some((x) => idOf(x) === ids.mu) }, topKeys: isObj(kem.data) ? Object.keys(kem.data) : null };
    if (owner) {
      const bu = await call('mu.getManyPaginated', { userId: owner, limit: 20 }, { label: 'byUserId_owner', save: false }); const bm = await call('mu.getManyPaginated', { memberId: owner, limit: 20 }, { label: 'byMemberId_owner', save: false }); const bc = commanders[0] ? await call('mu.getManyPaginated', { userId: commanders[0], limit: 20 }, { label: 'byUserId_commander', save: false }) : null;
      const has = (r) => (r?.ok ? itemsOf(r.data).some((x) => idOf(x) === ids.mu) : null);
      out.userIdVsMemberId = { ownerUsedAsUserId_returnsUnit: has(bu), ownerUsedAsMemberId_returnsUnit: has(bm), commanderUsedAsUserId_returnsUnit: bc ? has(bc) : 'n/a', countsUserIdOwner: itemsOf(bu.data).length };
    }
    const rt = (shared.rankingTypes ?? []).filter((t) => /mu|unit/i.test(t)); out.muRankingTypesFromValidationError = rt;
    if (rt[0]) { const r = await call('ranking.getRankingPage', { rankingType: rt[0], limit: 100 }, { label: `rank_${rt[0]}`, save: true, expect: [400] }); out.muRankingPage = { type: rt[0], ok: r.ok, count: itemsOf(r.data).length, rowKeys: itemsOf(r.data)[0] ? Object.keys(itemsOf(r.data)[0]) : null, nextCursorPresent: isObj(r.data) && !!r.data.nextCursor }; }
    const inv = { units: units.size, ownerInMembers: 0, ownerNotInMembers: [], commandersSubsetOfMembers: 0, commandersNotSubset: 0, managersSubsetOfMembers: 0, managersNotSubset: 0, ownerInCommanders: 0, ownerNotCommander: 0, noCommanders: 0, noManagers: 0, egyptUnits: 0, memberTypesAllStrings: true }; const mem2u = {};
    for (const u of units.values()) {
      const mem = Array.isArray(u.members) ? u.members : []; if (mem.some((x) => typeof x !== 'string')) inv.memberTypesAllStrings = false; const own = asId(u.user); const co = u.roles?.commanders ?? []; const ma = u.roles?.managers ?? [];
      if (own && mem.includes(own)) inv.ownerInMembers++; else inv.ownerNotInMembers.push({ mu: u._id, owner: own }); co.every((x) => mem.includes(x)) ? inv.commandersSubsetOfMembers++ : inv.commandersNotSubset++; ma.every((x) => mem.includes(x)) ? inv.managersSubsetOfMembers++ : inv.managersNotSubset++;
      own && co.includes(own) ? inv.ownerInCommanders++ : inv.ownerNotCommander++; if (!co.length) inv.noCommanders++; if (!ma.length) inv.noManagers++; if (u.country === ids.country) inv.egyptUnits++; for (const x of mem) (mem2u[x] ??= []).push(u._id);
    }
    inv.usersInMoreThanOneUnit = Object.values(mem2u).filter((v) => unique(v).length > 1).length; out.invariants = inv;
    out.invariantsScope = 'computed only over the units actually collected (see unfilteredWalk.completeness) - NOT over all units in the game unless that says PROVEN';
    const egMembers = unique([...units.values()].filter((u) => u.country === ids.country).flatMap((u) => u.members ?? [])); const spot = evenly(egMembers, 10); const sp = [];
    for (const uid of spot) { const r = await call('user.getUserLite', { userId: uid }, { label: 'muSpot', save: false, expect: [404] }); const muId = [...units.values()].find((u) => (u.members ?? []).includes(uid))?._id; sp.push({ user: uid, liteMu: r.ok ? r.data.mu ?? null : 'err', unitListingSays: muId, agree: r.ok ? (r.data.mu ?? null) === muId : null }); }
    out.userMuMatchesUnitMembership = { checked: sp.length, agree: sp.filter((x) => x.agree).length, disagree: sp.filter((x) => x.agree === false) };
    await writeDataset('mu_units_collected', [...units.values()]);
  });

  // ---------- D4 evidence: skills / progression / build indicators
  await phase('skills', 50, async (out) => {
    const rows = await rankingRows(); shared.profiles ??= new Map(); const want = evenly(rows.map((r) => r.user).filter(Boolean), 30);
    for (const id of want) { if (shared.profiles.has(id)) continue; const r = await call('user.getUserById', { userId: id }, { label: 'skillSample', save: false, expect: [404] }); if (r.ok && isObj(r.data)) rememberProfile(r.data); }
    const P = [...shared.profiles.values()].filter((p) => p.skills && p.leveling);
    const codes = unique(P.flatMap((p) => Object.keys(p.skills))); const perSkill = {};
    for (const c of codes) { const lv = P.map((p) => p.skills[c]?.level).filter((x) => typeof x === 'number'); perSkill[c] = { players: lv.length, minLevel: Math.min(...lv), maxLevel: Math.max(...lv), meanLevel: +(lv.reduce((a, b) => a + b, 0) / (lv.length || 1)).toFixed(2), playersAboveZero: lv.filter((x) => x > 0).length, skillObjectKeys: unique(P.flatMap((p) => p.skills[c]?.keys ?? [])), prestigeAboveZero: P.filter((p) => (p.skills[c]?.prestige ?? 0) > 0).length }; }
    const rowsPts = P.map((p) => { const L = p.leveling; const sum = Object.values(p.skills).reduce((a, s) => a + (typeof s?.level === 'number' ? s.level : 0), 0); const lv = Object.values(p.skills).map((s) => (typeof s?.level === 'number' ? s.level : 0)); const tri = lv.reduce((a, x) => a + (x * (x + 1)) / 2, 0); const AON = [0, 1, 2, 4, 7, 11, 16, 22, 30, 39, 49]; const aon = lv.reduce((a, x) => a + (AON[x] ?? NaN), 0); return { level: L.level, total: L.totalSkillPoints, spent: L.spentSkillPoints, available: L.availableSkillPoints, sumSkillLevels: sum, totalEqualsSpentPlusAvailable: L.totalSkillPoints === L.spentSkillPoints + L.availableSkillPoints, spentEqualsSumLevels: L.spentSkillPoints === sum, spentEqualsTriangular: L.spentSkillPoints === tri, spentEqualsAoNCumulative: L.spentSkillPoints === aon, prestige: L.prestige, prestigeLevel: L.prestigeLevel, freeReset: L.freeReset }; });
    out.sample = { profiles: P.length, fromEgyptCitizens: P.filter((p) => p.country === ids.country).length, fromTopDamageRanking: want.length };
    out.skillCodes = codes; out.perSkill = perSkill;
    out.progression = { rows: rowsPts.slice(0, 60), allTotalEqualsSpentPlusAvailable: rowsPts.every((r) => r.totalEqualsSpentPlusAvailable), allSpentEqualsSumOfSkillLevels: rowsPts.every((r) => r.spentEqualsSumLevels), costModelTests: { triangularCost_levelL_costsL: rowsPts.filter((r) => r.spentEqualsTriangular).length, aonCumulativeSchedule_1_1_2_3_4_5_6_8_9_10: rowsPts.filter((r) => r.spentEqualsAoNCumulative).length, sumOfLevels: rowsPts.filter((r) => r.spentEqualsSumLevels).length, of: rowsPts.length, note: 'which cost model reproduces leveling.spentSkillPoints for EVERY sampled player (v2 test player: triangular matches exactly; AoN schedule does not)' }, totalEqualsFourTimesLevel: rowsPts.filter((r) => r.total === 4 * r.level).length, totalEqualsFourTimesLevelMinusOne: rowsPts.filter((r) => r.total === 4 * (r.level - 1)).length, mismatchesSpentVsSum: rowsPts.filter((r) => !r.spentEqualsSumLevels).slice(0, 10), totalPerLevelRatios: unique(rowsPts.map((r) => (r.level ? +(r.total / r.level).toFixed(3) : null))).slice(0, 10), distinctLevelTotalPairs: unique(rowsPts.map((r) => `${r.level}:${r.total}`)).length, note: 'If total/level is constant across all sampled players the progression is linear; otherwise inspect rows. Do NOT reuse the AoN formula unless this matches.' };
    out.prestige = { playersWithAnySkillPrestige: P.filter((p) => Object.values(p.skills).some((s) => (s?.prestige ?? 0) > 0)).length, playersWithLevelingPrestige: rowsPts.filter((r) => r.prestige > 0 || r.prestigeLevel > 0).length, of: P.length };
    out.explicitBuildFieldSearch = { keyPathsMatching: [...(shared.buildKeyPaths ?? [])].slice(0, 40), verdict: 'If empty (or only unrelated paths such as preferences), no explicit build classification is exposed by user.getUserById; the 70% fallback applies.' };
    out.skillsExpiration = P.slice(0, 3).map((p) => p.skillsExpiration); out.skillVersions = unique(P.map((p) => p.skillVersion));
    out.lastSkillsResetAtPresent = P.filter((p) => p.lastSkillsResetAt).length;
    const cmp = []; for (const p of P.slice(0, 3)) { const r = await call('user.getUserSkills', { userId: p.id }, { label: 'skillsEndpoint', save: false }); const s = r.ok ? r.data?.skills : null; cmp.push({ user: p.id, getUserSkillsOk: r.ok, levelsEqualFullProfile: s ? Object.keys(p.skills).every((k) => s[k]?.level === p.skills[k]?.level) : null, hasLeveling: r.ok && isObj(r.data) ? 'leveling' in r.data : null, topKeys: r.ok && isObj(r.data) ? Object.keys(r.data) : null }); }
    out.getUserSkillsVsFullProfile = cmp;
    await writeDataset('skills_sample', P);
  });

  // ---------- R7 damage reliability
  await phase('damage', 40, async (out) => {
    const snap = await takeSnapshot(ids.user); out.snapshot = snap; await writeDataset('damage_snapshot', snap);
    const newest = [...(shared.citizenItems ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 6).map(idOf).filter(Boolean); const rows = [];
    for (const id of newest) {
      const l = await call('user.getUserLite', { userId: id }, { label: 'newest_lite', save: false, expect: [404] }); const a = await call('ranking.getRankingAround', { rankingType: 'userDamages', entityId: id }, { label: 'newest_around', save: false, expect: [400, 404, 500] });
      const arr = Array.isArray(a.data) ? a.data : itemsOf(a.data); const row = arr.find((x) => x.user === id);
      rows.push({ user: id, liteOk: l.ok, damagesCount: l.data?.stats?.damagesCount ?? null, damagesCountType: typeof l.data?.stats?.damagesCount, aroundStatus: a.status, aroundOk: a.ok, aroundReturnedRows: arr.length, hasOwnRow: !!row, rowValue: row?.value ?? null, aroundError: a.error?.message });
    }
    out.newestPlayers = { rows, liteHasDamageButNoRankingRow: rows.filter((r) => r.damagesCount !== null && !r.hasOwnRow).length, note: 'Absence from the ranking is NOT zero damage; use Lite stats.damagesCount.' };
    out.nextStep = 'Run again >= 1 hour later:  node probe-warera-v3.mjs --compare-snapshot <this output dir>  (lifetime vs season/reset evidence)';
  });

  // ---------- R8 search
  await phase('search', 18, async (out) => {
    const u = shared.username; if (!u) { out.skipped = 'username unavailable'; return; }
    const qs = [['prefix3', u.slice(0, 3)], ['prefix2', u.slice(0, 2)], ['single_char', u.slice(0, 1).toLowerCase()], ['middle', u.slice(1, 4)], ['no_match', 'zzzzqqqqxx']]; out.queries = [];
    for (const [label, text] of qs) {
      if (!text) continue; const r = await call('search.searchUsers', { searchText: text }, { label: `q_${label}`, save: label === 'prefix3' }); const hits = Array.isArray(r.data) ? r.data : itemsOf(r.data); const rel = [];
      if (['prefix3', 'middle'].includes(label)) for (const id of hits.map(asId).filter(Boolean).slice(0, 4)) { const l = await call('user.getUserLite', { userId: id }, { label: 'search_hit', save: false, expect: [404] }); const nm = l.data?.username; rel.push(typeof nm === 'string' ? { startsWith: nm.toLowerCase().startsWith(text.toLowerCase()), includes: nm.toLowerCase().includes(text.toLowerCase()) } : { unresolved: true }); }
      out.queries.push({ label, queryLength: text.length, status: r.status, ok: r.ok, resultType: Array.isArray(r.data) ? 'array' : typeof r.data, count: hits.length, itemType: hits.length ? typeof hits[0] : null, containsTestUser: hits.some((x) => asId(x) === ids.user), hitRelationToQuery: rel });
    }
    out.maxResultsSeen = Math.max(0, ...out.queries.map((q) => q.count));
  });

  // ---------- R9 batch cost (measured via ratelimit-remaining deltas; never provokes a 429)
  await phase('batch', 16, async (out) => {
    const pool = unique([...(shared.citizenItems ?? []).map(idOf).filter(Boolean).slice(0, 15), ids.user]); const pick = (i) => pool[i % pool.length]; const seq = [];
    const single = async (tag, i) => { const r = await call('user.getUserLite', { userId: pick(i) }, { label: tag, save: false }); seq.push({ step: tag, kind: 'single', status: r.status, remaining: Number(r.headers['ratelimit-remaining']), reset: Number(r.headers['ratelimit-reset']), limit: Number(r.headers['ratelimit-limit']) }); };
    const batch = async (tag, n) => { const b = await batchCall(Array.from({ length: n }, (_, i) => ({ proc: 'user.getUserLite', input: { userId: pick(i) } })), tag); seq.push({ step: tag, kind: `batch${n}`, status: b.status, remaining: Number(b.headers['ratelimit-remaining']), reset: Number(b.headers['ratelimit-reset']), isArray: b.isArray, itemResults: b.results?.length ?? null, itemsOk: b.results?.filter((x) => x.ok).length ?? null }); };
    await single('s0', 0); await single('s1', 1); await batch('b5', 5); await single('s2', 2); await batch('b10', 10); await single('s3', 3);
    out.sequence = seq;
    out.costDeltas = seq.slice(1).map((s, i) => ({ step: s.step, unitsConsumedSincePrevious: seq[i].remaining - s.remaining, windowResetBetween: s.reset > seq[i].reset }));
    out.interpretation = 'unitsConsumed for a single request should be 1. If b5 consumed ~1 => batch counts once; ~5 => per procedure. Ignore deltas where windowResetBetween=true.';
    const mixed = await batchCall([{ proc: 'user.getUserLite', input: { userId: pick(0) } }, { proc: 'user.getUserLite', input: { userId: '000000000000000000000000' } }, { proc: 'user.getUserLite', input: { userId: 'not-an-id' } }], 'mixed_errors');
    out.mixedBatch = { httpStatus: mixed.status, isArray: mixed.isArray, results: mixed.results, bodySnippet: mixed.bodySnippet, note: 'shows whether one failing item fails the whole batch and how per-item errors are reported' };
    out.rateLimitScope = 'per-IP vs global vs key cannot be determined from one client; NOT tested. 429/Retry-After deliberately NOT provoked (run stops at the first 429 if one occurs).';
  });

  // ---------- docs discovery (different path: /docs/, not the tRPC budget)
  if (cfg.docs) await phase('docs', 4, async (out) => {
    const url = 'https://api2.warera.io/docs/'; out.attempts = [];
    const fetchDoc = async (u) => { const r = await request({ url: u, headers: { accept: 'text/html,application/json,*/*' } }, `docs:${u}`, { useLimiter: false }); return r; };
    const r = await fetchDoc(url); out.attempts.push({ url, status: r.status, bytes: r.text.length, contentType: r.headers['content-type'] });
    if (r.status === 200) {
      await ensureDirs(); await writeFile(path.join(cfg.out, 'datasets', 'docs_index.txt'), maskString(r.text.slice(0, 400_000)), 'utf8');
      const links = unique([...r.text.matchAll(/(?:href|src)=["']([^"']+\.(?:json|ya?ml))["']/gi)].map((m) => m[1])).slice(0, 5); out.specLinks = links;
      for (const l of links.slice(0, 2)) { const full = new URL(l, url).href; if (!full.startsWith('https://api2.warera.io/')) continue; const d = await fetchDoc(full); out.attempts.push({ url: full, status: d.status, bytes: d.text.length }); if (d.status === 200) await writeFile(path.join(cfg.out, 'datasets', `docs_spec_${out.attempts.length}.txt`), maskString(d.text.slice(0, 1_500_000)), 'utf8'); }
    }
    out.note = 'Raw docs saved to datasets/docs_*.txt for offline reading (procedure list, skill/region/government endpoints). Not interpreted by the probe.';
  });
}

// ------------------------------------------------------------------ damage snapshots
async function takeSnapshot(userId) {
  const lite = await call('user.getUserLite', { userId }, { label: 'snap_lite', save: false });
  const around = await call('ranking.getRankingAround', { rankingType: 'userDamages', entityId: userId }, { label: 'snap_around', save: false });
  const page = await call('ranking.getRankingPage', { rankingType: 'userDamages', limit: 1 }, { label: 'snap_page', save: false });
  const row = (Array.isArray(around.data) ? around.data : itemsOf(around.data)).find((x) => x.user === userId);
  return { takenAt: new Date().toISOString(), userId, liteOk: lite.ok, damagesCount: lite.data?.stats?.damagesCount ?? null, rankingsUserDamagesValue: lite.data?.rankings?.userDamages?.value ?? null, weeklyUserDamagesValue: lite.data?.rankings?.weeklyUserDamages?.value ?? null, aroundRowValue: row?.value ?? null, aroundRowRank: row?.rank ?? null, rankingSnapshotUpdatedAt: page.data?.ranking?.updatedAt ?? null, rankingCount: page.data?.ranking?.count ?? null };
}
async function compareSnapshot() {
  cur = { phase: 'compare', cap: 8, count: 0 }; const out = analysis.compare = {};
  const prev = JSON.parse(await readFile(path.join(path.resolve(cfg.compare), 'datasets', 'damage_snapshot.json'), 'utf8')); const now = await takeSnapshot(prev.userId);
  const hours = (Date.parse(now.takenAt) - Date.parse(prev.takenAt)) / 3_600_000;
  out.previous = prev; out.current = now; out.elapsedHours = +hours.toFixed(2);
  out.deltas = { damagesCount: now.damagesCount - prev.damagesCount, weeklyUserDamagesValue: now.weeklyUserDamagesValue - prev.weeklyUserDamagesValue, rankingValueVsLiteNow: now.aroundRowValue === null ? 'no ranking row' : now.aroundRowValue - now.damagesCount };
  out.rankingSnapshotAdvanced = prev.rankingSnapshotUpdatedAt !== now.rankingSnapshotUpdatedAt;
  out.verdict = hours < 1 ? 'TOO SOON: wait >= 1 hour' : now.damagesCount >= prev.damagesCount ? 'damagesCount did not decrease (consistent with lifetime; a reset/season would show a decrease)' : 'damagesCount DECREASED -> possible reset/season scope: investigate before using for ranks';
  await writeDataset('damage_compare', out); await flush();
}

// ------------------------------------------------------------------ report
function buildReport() {
  const a = analysis; const L = [];
  L.push(`# WarEra probe v${VERSION} report`, '', `Generated ${new Date().toISOString()} - requests sent: ${state.requests}/${cfg.maxRequests} - base: ${cfg.base} - anonymous GET only`, '',
    '> Observed facts only. "UNPROVEN"/"PARTIAL"/"inconclusive" mean the data does NOT justify a conclusion.', '', '## Run health', '',
    `- HTTP 429 received: **${state.rateLimited}**${state.halted ? ` - RUN STOPPED: ${state.haltReason}` : ''}`,
    `- Requests per phase: ${Object.entries(state.byPhase).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `- Lowest \`ratelimit-remaining\` observed: ${state.minRemaining}; limiter waits for window reset: ${state.limiterWaits}; latency p50/p95 ms: ${pct(state.latencies, 50)}/${pct(state.latencies, 95)}`,
    `- Rate-limit-like headers seen: ${[...state.headerNames].filter((h) => /rate|limit|retry/.test(h)).join(', ') || 'none'}`,
    `- Unexpected failed requests (non-2xx outside deliberate error probes): **${state.unexpected.length}**`, ...state.unexpected.slice(0, 25).map((u) => `  - ${u.phase} ${u.proc}:${u.label} -> ${u.status} ${u.error ?? ''}`));
  if (a.errors.length) L.push('', '## Script errors', '', ...a.errors.map((e) => `- ${e.phase}: ${e.message}`));
  const h = [];
  if (a.companies?.ownershipVerdict) h.push(`- R1 companies: ${a.companies.ownershipVerdict}; perPage3 count=${a.companies.variants?.perPage3?.count}; max companies in 25-player sample=${a.companies.sampleOwners?.maxCount}; managers non-null=${a.companies.managers?.nonNull}/${a.companies.managers?.checked}`);
  if (a.citizens?.walk) h.push(`- R3 citizens (Egypt): ${a.citizens.walk.uniqueIds} ids over ${a.citizens.walk.pages} pages; stop=${a.citizens.walk.stop}; completeness=${a.citizens.walk.completeness}; test user: ${a.citizens.testUserVerdict}; spot-check country==Egypt ${a.citizens.spotChecks?.countryIsEgypt}/${a.citizens.spotChecks?.ok}`);
  if (a.census?.coverage) h.push(`- R4 census: ${a.census.coverage.governmentsOk}/${a.census.coverage.countriesRequested} governments; titles observed: ${Object.keys(a.census.titleValues ?? {}).join(', ')}`);
  if (a.parties?.invariants) h.push(`- R5 parties: ${a.parties.invariants.parties} parties; leaderNotInMembers=${a.parties.invariants.leaderNotInMembers.length}; treasurerNotInMembers=${a.parties.invariants.treasurerNotInMembers.length}; councilNotSubset=${a.parties.invariants.councilNotSubset.length}; inactive⊂members ${a.parties.inactiveIds?.allSubsetOfMembers}/${a.parties.inactiveIds?.checked}`);
  if (a.units?.invariants) h.push(`- R6 units: ${a.units.invariants.units} collected; walk completeness=${a.units.unfilteredWalk?.completeness}; countryId filter honoured=${a.units.countryIdParam?.allCountryEqualsEgypt}; userId/memberId: ${JSON.stringify(a.units.userIdVsMemberId)}`);
  if (a.skills?.progression) h.push(`- D4 skills: ${a.skills.sample?.profiles} profiles; total=spent+available for all: ${a.skills.progression.allTotalEqualsSpentPlusAvailable}; cost-model matches ${JSON.stringify(a.skills.progression.costModelTests)}; build-like keys: ${(a.skills.explicitBuildFieldSearch?.keyPathsMatching ?? []).join(', ') || 'none'}`);
  if (a.damage?.snapshot) h.push(`- R7 damage snapshot taken (damagesCount=${a.damage.snapshot.damagesCount}); players with Lite damage but no ranking row: ${a.damage.newestPlayers?.liteHasDamageButNoRankingRow}`);
  if (a.batch?.costDeltas) h.push(`- R9 batch deltas: ${a.batch.costDeltas.map((d) => `${d.step}:${d.unitsConsumedSincePrevious}${d.windowResetBetween ? '(reset)' : ''}`).join(' ')}`);
  if (h.length) L.push('', '## Headlines', '', ...h);
  L.push('', '## Details (JSON; full data in analysis.json and datasets/)', '');
  for (const k of [...ALL_PHASES, 'compare', 'rateLimit429']) { if (a[k] === undefined) continue; let s = JSON.stringify(sanitize(a[k]), null, 2); if (s.length > 9000) s = `${s.slice(0, 9000)}\n... (truncated; see analysis.json)`; L.push(`### ${k}`, '```json', s, '```', ''); }
  return L.join('\n');
}
async function flush() {
  analysis.finishedAt = new Date().toISOString(); analysis.requestsSent = state.requests; analysis.rateLimited = state.rateLimited; analysis.halted = state.halted ? state.haltReason : false; analysis.requestsByPhase = state.byPhase;
  analysis.unexpectedFailures = state.unexpected; analysis.rateLimitHeaderNames = [...state.headerNames].filter((h) => /rate|limit|retry/.test(h)); analysis.environment = { node: process.version, platform: process.platform, usedApiKey: false };
  await writeJson('analysis.json', analysis); await ensureDirs(); await writeFile(path.join(cfg.out, 'REPORT.md'), maskString(buildReport()), 'utf8');
}
async function finish() { await flush(); console.log(`\nDone. ${state.requests} requests (429 seen: ${state.rateLimited}${state.halted ? `; STOPPED: ${state.haltReason}` : ''}). Output folder:\n  ${cfg.out}\nZip the WHOLE folder and send it.`); }

process.on('SIGINT', async () => { state.halted = true; state.haltReason = 'interrupted by user (Ctrl+C)'; await finish(); process.exit(130); });
try { await runAll(); } catch (e) { if (!(e instanceof HaltError)) { analysis.errors.push({ phase: 'fatal', message: maskString(String(e?.stack ?? e)).slice(0, 600) }); process.exitCode = 1; } console.error(`STOP: ${e?.message ?? e}`); }
finally { await finish(); }

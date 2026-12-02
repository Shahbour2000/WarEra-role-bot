#!/usr/bin/env node
// Read-only WarEra API smoke test. Only this explicit GET allowlist can run.
// Raw responses are written locally; API keys are never printed or persisted.
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BASE = (process.env.WARERA_API_BASE || 'https://api2.warera.io/trpc').replace(/\/$/, '');
const apiKey = process.env.WARERA_API_KEY;
const sample = {
  playerId: process.env.WARERA_PLAYER_ID || '6b0d92bebf061076fddeb014',
  countryId: process.env.WARERA_COUNTRY_ID || '6813b6d546e731854c7ac845',
  regionId: process.env.WARERA_REGION_ID || '6813b70c9403bc4170a5db3d',
  partyId: process.env.WARERA_PARTY_ID || '6a79de6975f7e0a849585df8',
  inactivePartyUserId: process.env.WARERA_INACTIVE_PARTY_USER_ID || '69df61ad6e69016f87379e5e',
  muId: process.env.WARERA_MU_ID || '6a2e8f3ca43c96d419ce63ae',
  muNoCommanderId: '6b0ed88cc8a78d3cded0b186',
  muLeaderManagerSplitId: '6b0ecceac5966320f2cf4523',
  muOrdinaryId: '6b0f0b3c1aceceadfd3366bf',
  muTakeoverFormerOwnerId: '6976249f7e891b8ec53d15d8',
  muTakeoverNewOwnerId: '69d025fc943402fe42a192f5',
  companyId: process.env.WARERA_COMPANY_ID || '6b0d94aea74b62cf0a9c6f35',
};

// Keep this list reviewable. No mutations, arbitrary URL paths, or POST calls.
const procedures = [
  ['country.getAllCountries', {}],
  ['country.getCountryById', { countryId: sample.countryId }],
  ['user.getUserById', { userId: sample.playerId }],
  ['user.getUserById', { userId: sample.inactivePartyUserId }, 'user.getUserById.inactivePartyUser'],
  ['user.getUserLite', { userId: sample.playerId }],
  ['user.getUsersByCountry', { countryId: sample.countryId, limit: 10 }],
  ['government.getByCountryId', { countryId: sample.countryId }],
  ['party.getById', { partyId: sample.partyId }],
  ['party.getManyPaginated', {}],
  ['party.getInactiveMemberIds', { partyId: sample.partyId }],
  ['mu.getById', { muId: sample.muId }],
  ['mu.getById', { muId: sample.muNoCommanderId }, 'mu.getById.noCommander'],
  ['mu.getById', { muId: sample.muLeaderManagerSplitId }, 'mu.getById.leaderManagerSplit'],
  ['mu.getById', { muId: sample.muOrdinaryId }, 'mu.getById.ordinary'],
  ['mu.getManyPaginated', { limit: 10 }],
  ['mu.getManyPaginated', { limit: 10, userId: sample.muTakeoverNewOwnerId }, 'mu.getManyPaginated.takeoverNewOwner'],
  ['mu.getManyPaginated', { limit: 10, userId: sample.muTakeoverFormerOwnerId }, 'mu.getManyPaginated.takeoverFormerOwner'],
  ['muMember.getByMu', { muId: sample.muId }],
  ['company.getById', { companyId: sample.companyId }],
  ['company.getCompanies', { userId: sample.playerId, perPage: 1 }],
  ['region.getById', { regionId: sample.regionId }],
  ['search.searchAnything', { searchText: 'GH0STl' }],
];
const allowed = new Set(procedures.map(([name]) => name));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.resolve(process.env.WARERA_OUTPUT_DIR || `api-smoke-results/${stamp}`);
await fs.mkdir(outDir, { recursive: true });

function summarize(value) {
  if (Array.isArray(value)) return { type: 'array', length: value.length, itemKeys: value[0] && typeof value[0] === 'object' ? Object.keys(value[0]) : [] };
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    const nextCursor = typeof value.nextCursor === 'string';
    return { type: 'object', keys, nextCursorPresent: nextCursor, itemsLength: Array.isArray(value.items) ? value.items.length : undefined };
  }
  return { type: value === null ? 'null' : typeof value };
}

function curlConfigQuote(value) {
  if (/[\r\n]/.test(value)) throw new Error('Header/config values cannot contain line breaks');
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
function get(url) {
  // curl honors the Windows/macOS/Linux proxy environment used by this runtime.
  // The API key is sent to curl through stdin, never its command line or output.
  return new Promise((resolve, reject) => {
    const child = spawn('curl', ['--config', '-'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => {
      const marker = '\n__WARERA_STATUS__';
      const split = stdout.lastIndexOf(marker);
      if (code !== 0 || split < 0) return reject(new Error(stderr.trim() || `curl exited with status ${code}`));
      const wire = stdout.slice(0, split);
      const headerEnd = wire.indexOf('\r\n\r\n');
      const headerText = headerEnd >= 0 ? wire.slice(0, headerEnd) : '';
      const raw = headerEnd >= 0 ? wire.slice(headerEnd + 4) : wire;
      const headers = {};
      for (const line of headerText.split(/\r?\n/).slice(1)) {
        const at = line.indexOf(':');
        if (at > 0) headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
      }
      const status = Number(stdout.slice(split + marker.length).trim());
      resolve({ status, raw, headers });
    });
    const lines = [`url = ${curlConfigQuote(url)}`, 'request = "GET"', 'silent', 'show-error', 'max-time = 20', 'dump-header = "-"', `write-out = "\\n__WARERA_STATUS__%{http_code}"`, 'header = "accept: application/json"'];
    if (apiKey) lines.push(`header = ${curlConfigQuote(`X-API-Key: ${apiKey}`)}`);
    child.stdin.end(`${lines.join('\n')}\n`);
  });
}

const results = [];
for (const [procedure, input, fileName] of procedures) {
  if (!allowed.has(procedure)) throw new Error(`Blocked non-allowlisted procedure: ${procedure}`);
  const query = `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const url = `${BASE}/${procedure}${query}`;
  const started = Date.now();
  let status = null, responseHeaders = {}, parsed = null, error = null, raw = '';
  try {
    const response = await get(url);
    status = response.status;
    for (const key of ['content-type', 'ratelimit-limit', 'ratelimit-remaining', 'ratelimit-reset', 'retry-after']) {
      if (response.headers[key]) responseHeaders[key] = response.headers[key];
    }
    raw = response.raw;
    try { parsed = JSON.parse(raw); } catch { error = 'Response body was not valid JSON'; }
    if (status >= 400) error ||= parsed?.error?.message || `HTTP ${status}`;
  } catch (e) { error = e?.name === 'TimeoutError' ? 'Request timed out after 20 seconds' : String(e?.message || e); }
  const safeName = (fileName || procedure).replace(/[^a-zA-Z0-9_.-]/g, '_');
  await fs.writeFile(path.join(outDir, `${safeName}.json`), raw || JSON.stringify({ error }), 'utf8');
  results.push({ procedure, method: 'GET', status, elapsedMs: Date.now() - started, headers: responseHeaders, error, response: parsed ? summarize(parsed?.result?.data ?? parsed) : null, rawFile: `${safeName}.json` });
  // Honor the observed 100/minute response limit with a conservative single-run pace.
  await sleep(700);
}

// Follow one returned cursor for the country-user endpoint to characterize pagination.
const paginationInputs = [
  ['user.getUsersByCountry', { countryId: sample.countryId, limit: 10 }],
  ['party.getManyPaginated', {}],
  ['mu.getManyPaginated', { limit: 10 }],
  ['company.getCompanies', { userId: sample.playerId, perPage: 1 }],
];
const pagination = [];
for (const [procedure, firstInput] of paginationInputs) {
  const firstResult = results.find(x => x.procedure === procedure);
  const firstBody = JSON.parse(await fs.readFile(path.join(outDir, firstResult.rawFile), 'utf8'));
  const cursor = firstBody?.result?.data?.nextCursor;
  const entry = { procedure, firstPageStatus: firstResult.status, firstPageItems: firstBody?.result?.data?.items?.length ?? null, firstPageNextCursor: Boolean(cursor), secondPageRequested: false };
  if (cursor) {
    await sleep(700);
    const input = { ...firstInput, cursor };
    const response = await get(`${BASE}/${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`);
    const rawFile = `${procedure}.page2.json`;
    await fs.writeFile(path.join(outDir, rawFile), response.raw, 'utf8');
    let body; try { body = JSON.parse(response.raw); } catch { body = null; }
    Object.assign(entry, { secondPageRequested: true, secondPageStatus: response.status, secondPageItems: body?.result?.data?.items?.length ?? null, secondPageNextCursor: Boolean(body?.result?.data?.nextCursor), rawFile });
  }
  pagination.push(entry);
}
const report = { startedAt: new Date().toISOString(), base: BASE, authHeaderConfigured: Boolean(apiKey), method: 'GET only', procedureCount: results.length, results, pagination };
await fs.writeFile(path.join(outDir, 'summary.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify({ outputDirectory: outDir, authHeaderConfigured: Boolean(apiKey), procedureCount: results.length, results, pagination }, null, 2));

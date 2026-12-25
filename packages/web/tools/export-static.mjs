#!/usr/bin/env node
/**
 * The static site is served raw by the static host, so the product brand that the server normally applies on the way out
 * (packages/core/src/brand.ts, brandify) never happens there. This applies the same three substitutions to the text assets
 * before the host serves them: "AoN Role Bot" -> the bot name, "Age of Nations" -> the game name, and a standalone "AoN".
 * Fonts and images are copied byte-for-byte and are never rewritten.
 *
 * Usage: node tools/export-static.mjs --out <dir>   (write a branded copy)
 *        node tools/export-static.mjs --in-place    (brand the checkout itself; for a disposable build container)
 */
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'public');
const GAME = process.env.BRAND_GAME || 'WarEra';
const BOT = process.env.BRAND_BOT || 'WarEra Role Bot';
// The same content types packages/web/src/app.ts brandifies: text/* and application/javascript.
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt', '.svg', '.webmanifest']);

export const brandify = (s) => s.split('AoN Role Bot').join(BOT).split('Age of Nations').join(GAME).replace(/\bAoN\b/g, GAME);

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
});

const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const inPlace = args.includes('--in-place');
if (outFlag === -1 && !inPlace) {
  console.error('usage: node tools/export-static.mjs --out <dir> | --in-place');
  process.exit(2);
}

const target = inPlace ? publicDir : args[outFlag + 1];
if (!inPlace) {
  if (!target) { console.error('--out needs a directory'); process.exit(2); }
  rmSync(target, { recursive: true, force: true });
  cpSync(publicDir, target, { recursive: true });
}

let rewritten = 0;
for (const file of walk(target)) {
  if (!TEXT.has(extname(file).toLowerCase()) || !statSync(file).isFile()) continue;
  const before = readFileSync(file, 'utf8');
  const after = brandify(before);
  if (after !== before) { writeFileSync(file, after); rewritten += 1; }
}
console.log(`brand: ${BOT} / ${GAME}; rewritten ${rewritten} text files in ${target}`);

#!/usr/bin/env node
//   DATABASE_URL=...          node scripts/db-backup.mjs backup [folder=backups]
//   RESTORE_DATABASE_URL=...  node scripts/db-backup.mjs restore <file.dump>      (an EMPTY database, never the live one)
import { backup, restore } from './db-backup-lib.mjs';

const [cmd, arg] = process.argv.slice(2);
const need = (k) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set`); return v; };
try {
  if (cmd === 'backup') {
    const r = await backup({ url: need('DATABASE_URL'), dir: arg ?? 'backups' });
    console.log(`backup written: ${r.file}\nmanifest: ${r.manifestFile}\ntables: ${Object.keys(r.expected.rows).length}`);
  } else if (cmd === 'restore' && arg) {
    const url = need('RESTORE_DATABASE_URL');
    if (url === process.env['DATABASE_URL']) throw new Error('RESTORE_DATABASE_URL must not be DATABASE_URL');
    const r = await restore({ url, file: arg });
    console.log(r.ok ? 'restore verified: row counts, row contents, migrations, indexes, triggers and constraints match' : `restore DIFFERS in: ${r.problems.join(', ')}`);
    process.exitCode = r.ok ? 0 : 1;
  } else { console.error('usage: db-backup.mjs backup [folder] | restore <file.dump>'); process.exitCode = 2; }
} catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }

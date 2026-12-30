# Backup and restore

`scripts/db-backup.mjs` copies the bot database (schema `public`) and restores it into a **new, empty** database.
Login sessions (`dashboard_sessions`) are not copied: everybody signs in again.

## Requirements
- `pg_dump` and `pg_restore` on PATH, at least the same major version as the server (check with `SELECT version()`).
- A direct or session-mode connection (the backup holds one snapshot across the counts and the dump).
- `npm ci` in the repository.

## Commands
```bash
DATABASE_URL=...          node scripts/db-backup.mjs backup            # writes backups/warera-<time>.dump and .dump.json
RESTORE_DATABASE_URL=...  node scripts/db-backup.mjs restore <file.dump>
```
Never point `RESTORE_DATABASE_URL` at the live database. A dump holds real user data: keep it private (`backups/` is git-ignored).

The restore prints `restore verified` only when row counts, row contents (one digest per table), migration checksums and the names
of indexes, triggers and constraints match the manifest. It exits non-zero otherwise.

## Rehearsals
| Date | Source | Server | Result |
| --- | --- | --- | --- |
| 2026-12-30 | synthetic data, migrations up to 0028 | PostgreSQL 16.16, local | verified (test and command line); a non-empty target was refused |
| — | a backup of the production database | — | **not done yet** |

The automated rehearsal is `packages/db/test/backup.test.ts`. CI runs it in the `restore-rehearsal` job against PostgreSQL 16. Locally:
```bash
cd packages/db && REQUIRE_RESTORE_REHEARSAL=1 TEST_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/postgres npx vitest run test/backup.test.ts
```

# Stage 0 — Isolation & baseline (recorded 2026-12-05)

## Isolation
- Working repo: `warera-role-bot` (git), branch `warera/main`, created from commit `48121f2` (pristine import of `AoN-role-bot-main`).
- Tags on that commit: `aon-baseline-v1`, `aon-final` (original AoN source, recoverable at any time).
- Original archive kept untouched; SHA-256 `a9f47f72474748afc2ceca8de3dd0b64975862a86b5c0ae5b95d367bac273523`.
- No application code changed in Stage 0. Only added: `.env.example`, this file.

## Baseline (Linux sandbox, Node + PGlite; suites run per package/batch because of the 300 s command limit)
| Package | Result |
|---|---|
| `npm ci` | OK (npm audit: 9 vulnerabilities — 2 critical, 3 high, 4 moderate; not triaged, no changes made) |
| core | 147/147 |
| aon-client | 74/74 |
| db | 193/193 (2 batches) |
| sync | 237 passed + 1 skipped (see below) |
| bot | 156/156 |
| web | 20 files; 19 files green as whole files (332 tests) + `ui.test.ts` see below |
| `npm run typecheck` | exit 0, 6 workspaces, 0 errors |

### Skipped test (explained)
`packages/sync/test/strict-membership.test.ts:146` uses `it.runIf(TEST_DATABASE_URL)`: it runs only against a real PostgreSQL.
Run against PostgreSQL 16 (`TEST_DATABASE_URL=postgres://…`): `strict-membership` 12/12 passed, including this test.
Effective sync baseline: 238/238.

### web `ui.test.ts` (72 tests) — environment issue, not an assertion failure
Run as a single file with the DEFAULT pool (forks) in the sandbox the vitest worker exits unexpectedly (`Worker exited unexpectedly`) after ~20 tests
(jsdom-heavy file; not heap — reproduced with `--max-old-space-size=3072`). Run per `describe` block (via `-t`) every block passes
(no failure anywhere). Filters overlap slightly, so the exact per-test count is not claimed. Status: **passes by parts; whole-file run unverified in this sandbox.**
On the owner's Windows machine run: `npm test -w @aon/web` and report whether `ui.test.ts` completes.

## Commands for the owner's machine (PowerShell)
```powershell
npm ci
npm test
npm run typecheck
# optional, to run the skipped test (needs a throw-away PostgreSQL superuser URL — NOT production):
$env:TEST_DATABASE_URL="postgresql://postgres:PASSWORD@localhost:5432/postgres"; npm test -w @aon/sync
```

### Update (Stage 3): `ui.test.ts` diagnosis
- `vitest run test/ui --pool=threads` -> **72/72 passed** as one file. Default (`forks`) pool: the child process dies after ~16-22 tests with no stack trace
  (only jsdom's harmless "Not implemented: scrollTo / navigation" warnings). No assertion fails; no code path in the test or app calls `process.exit`.
- Conclusion: the tests are correct; the crash is the forked worker in this sandbox (Linux, 4 GB, 1 CPU), root cause not identified. No application or test change is needed.
  If it also happens on the owner's Windows machine, run `npm test -w @aon/web -- --pool=threads` (no config change required).

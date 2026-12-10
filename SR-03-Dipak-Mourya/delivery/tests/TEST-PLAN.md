# Tests first

All tests are written before code, run independently on a fresh database, and use fictional data. "Written before code" stays N until the failing test exists.

| Test | Requirement | Covers (boundary / negative / edge) | Written before code (Y/N) | Passing |
|---|---|---|---|---|
| T-01 progress = completed mandatory / total mandatory | R-1 | 0 of n, n of n, one missing; optional modules ignored | Y (red 65acc80) | Y (green) |
| T-02 progress never above 100 and ignores export `pct_complete` | R-1 | export value 175 | Y (red 65acc80) | Y (green) |
| T-03 enrolled version = earliest row | R-2 | later rows stamped 3; mixed date formats | Y (red 65acc80) | Y (green) |
| T-04 completion with score 70 issues exactly one certificate | R-3 | score 70 passes; repeat run issues no second | Y (red 65acc80, 95f3ce7) | Y (green, domain level) |
| T-05 withdrawn learner gets none | R-3 | complete and withdrawn | Y (red 65acc80) | Y (green) |
| T-06 score below 70 or missing gets none | R-3 | 69 fails; blank; non-numeric; below 0; above 100 | Y (red 65acc80) | Y (green) |
| T-07 valid ID verifies and shows only name, course, issue date | R-4 | no email, no score, no learner ID in response | Y (red 95f3ce7) | Y (green, domain level) |
| T-08 unknown, revoked or replaced ID does not verify | R-4 | malformed ID; old file after reissue | Y (red 95f3ce7) | Y (green, domain level) |
| T-09 correction reissues with the same ID, old PDF invalid | R-5 | non-admin refused | Y (red ef21bd1) | Y (green; domain and PostgreSQL, no HTTP/UI) |
| T-10 correction recorded in audit | R-5 | old and new value, actor | Y (red ef21bd1) | Y (green; domain and PostgreSQL, no HTTP/UI) |
| T-11 invalid values rejected and previous valid kept | R-6 | score 1.01, -1, "abc"; pct over 100 | Y (red 65acc80) | Y (green) |
| T-12 M9 excluded and reported | R-6 | does not affect progress | Y (red 65acc80) | Y (green) |
| T-13 learner sees only own record | R-7 | other learner's ID refused; no lookup by ID without sign-in | N | N |
| T-14 View Certificate only when completed and passed | R-7 | withdrawn, failed, incomplete | N | N |
| T-15 admin routes refuse anonymous and learner | R-8 | UI hidden is not enough: direct API call | N | N |
| T-16 admin login good, bad, lockout, logout | R-8 | session invalid after logout | N | N |
| T-17 import upsert: latest wins, re-import changes nothing, invalid keeps previous | R-6 | duplicate keys; mixed dates; bad header; empty file; CSV injection cells | Y (red 2f9067b) | Y (green; also on PostgreSQL, 06d1be2) |
| T-18 import cannot reactivate a withdrawn learner | R-11 | row rejected and logged; summary counts | Y (red 2f9067b) | Y (green; also on PostgreSQL, 06d1be2) |
| T-19 admin edit of name, score, percentage, status audited | R-9 | percentage override never changes eligibility | Y (red ef21bd1) | Y (green; domain and PostgreSQL, no HTTP/UI) |
| T-20 score edit moves the certificate | R-9 | drops below 70 revokes; reaching 70 issues | Y (red ef21bd1) | Y (green; domain and PostgreSQL, no HTTP/UI) |
| T-21 audit log append-only and admin-only | R-10 | no edit or delete path | Y (red 06d1be2) | Y (green, database level; no admin-only page yet) |
| T-22 withdrawal permanent and idempotent | R-11 | double request; learner and import cannot reactivate; unknown ID | N | N |
| T-23 withdrawal revokes certificate | R-11 | certificate no longer verifies | N | N |
| T-24 search plus pagination consistent | R-12 | page counts match filter; load-more adds no duplicates; empty result | N | N |

## Run evidence (2026-12-10, packages/domain)
- `npx vitest run`: 6 files, **70 tests passed**. `npx tsc --noEmit`: clean.
- Coverage of `src/`: statements 99.37%, branches 96.29%, functions 92.3%.
- Mutation check: pass mark 70 to 69, floor to round, ignoring withdrawn, month-first dates: each made a test fail; code restored.
- Extra tests beyond T-01..T-12: time parsing (15), edge cases (18). Not yet covered: T-07..T-10, T-13..T-24 (API and UI, not built).

## Run evidence update (2026-12-10, import planner)
- `npx vitest run`: 8 files, **106 tests passed**. `npx tsc --noEmit`: clean. Coverage of `src/`: statements 99.71%, branches 97.58%, functions 94.73%.
- New files: `csv.test.ts` (13), `import.test.ts` (23). T-17 and T-18 are covered at the planning level only. Database-level tests for them are NOT written (no Docker engine running).
- Mutation checks (import): allow reactivation, blank overwrites score, older row overwrites newer, earliest duplicate wins. Each fails one test; code restored and verified identical to backup.
- Real export, end to end: 1,325 added, 103 skipped, 0 failed, 0 held; re-import 0 changes.
- Still unwritten: T-07 to T-10, T-13 to T-16, T-19 to T-24.

## Run evidence update (2026-12-10, certificates and verification)
- `npx vitest run`: 11 files, **174 tests passed**; `tsc` clean. Coverage of `src/`: statements 99.79%, branches 97.44%, functions 96.15%.
- New: `certificate-id.test.ts` (17), `certificate.test.ts` (29), `verify.test.ts` (22). T-04..T-08 are covered at the pure-rule level only. No storage, HTTP or database test exists for them.
- 12 mutation checks, each fails at least one test (see DEC-020). Real export: 199 certificates, unique ids, none withdrawn, re-run issues none.
- Still unwritten: T-09, T-10, T-13 to T-16, T-19 to T-24. T-17, T-18 have no database-level test (Docker engine not running).

## Run evidence update (2026-12-10, PostgreSQL layer)
- `apps/api`: 2 files, **52 tests passed** against a disposable `postgres:16-alpine` container; domain package still 174. Coverage of `apps/api/src`: statements 97.85%, branches 92.5%.
- T-17 and T-18 now also covered at the database level. T-21 (append-only) covered at the database level only; the admin-only audit page does not exist yet.
- Mutation checks on the schema and repository: 9 run, 8 caught (1 after a new test), 1 equivalent. See DEC-021.
- Still unwritten: T-09, T-10, T-13 to T-16, T-19, T-20, T-22 to T-24.

## Run evidence update (2026-12-10, correction and admin edits)
- Domain: **246 tests passed** (13 files). API on PostgreSQL 16: **74 tests passed** (3 files). `tsc` clean in both. Coverage: domain 99.85% statements; API 98.9% statements, 90.1% branches.
- T-09, T-10, T-19, T-20 covered at the domain and database level only. No HTTP or UI test exists for them.
- Break-it checks: domain 11 (all caught), database 9 (7 caught after 3 added tests, 2 equivalent). See DEC-022.
- Still unwritten: T-13 to T-16, T-22 to T-24, and every HTTP, login, rate-limit and UI test.

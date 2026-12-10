# Plan (before code)

Decisions: DEC-005 to DEC-013 in `docs/stage0/DEC_Log.md`. Hosting, learner login method and email mapping are unconfirmed (Brightpath IT); code stays independent of them.

## Data model / schema (PostgreSQL)
- `courses`, `course_versions`, `course_modules` (module id, mandatory, `is_assessment`): courses are data so more can be added later.
- `learners` (learner_id, name, timezone, status active or withdrawn).
- `enrollments` (learner, course, enrolled_version = earliest row).
- `module_progress` (learner + course + module key, completed_at UTC, score integer 0 to 100, constraints mirror the rules; raw export pct kept for audit only).
- `certificates` (certificate_id random and unique, learner, course, version number, issued_at, status active, revoked or replaced, supersedes).
- `audit_log` (append-only: actor, action, entity, old, new, reason, import id, time).
- `import_runs` (counts: added, updated, skipped, failed; rejected rows with reasons).
- `admins` (email, argon2 hash, lockout fields). Learner emails, if the OTP fallback is used, in a separate table used only for sign-in.

## Structure
- `packages/domain`: pure rules (progress, eligibility, validation, date normalisation). No I/O.
- `apps/api` (Fastify, Zod): imports, auth, admin, certificates, verification.
- `apps/web` (Next.js): learner portal, `/admin`, audit log page, public verification page.
- `db/migrations`. `AuthProvider` interface with a fake provider for tests.

## Test list (write first)
T-01 to T-24 in `tests/TEST-PLAN.md`. Domain tests first (T-01 to T-06, T-11, T-12), then API tests with Fastify inject, then UI tests.

## Order of build
1. `packages/domain` rules, tests first. 2. Database and import (F-08, F-05). 3. Certificates and verification (F-02, F-03). 4. Admin auth, edits, audit (F-07, F-09, F-10, F-04). 5. Withdrawal (F-11). 6. Admin search and paging (F-12). 7. Learner portal behind AuthProvider (F-06).

## Will NOT build now
Real platform login, real email sending, hosting or deployment configuration, multi-course admin screens, anything awaiting Brightpath IT.

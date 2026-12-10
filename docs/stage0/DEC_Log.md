# DEC log

## DEC-001 — Tier decision (2026-12-10)
- Decision: tier = **full**, Track A (greenfield, empty repo, no commits).
- Rationale: intake rule "when in doubt one tier up"; owner chose Full. Money/permissions/regulated-data floor: answered No.
- Open: srcGlobs/testGlobs left at kit defaults — stack not yet chosen. [UNVERIFIED] until architecture pack (HG-2).
- Decided by: repo user (named Gate Owner [UNVERIFIED — not yet named]).

## DEC-002 — Owner and source globs (2026-12-10)
- Owner / Gate Owner (HG signatures): **Dipak-Mourya**, named by repo user. Closes the open owner item in DEC-001.
- srcGlobs: `src/**`, `lib/**`, `app/**`; testGlobs: `test/**`, `tests/**`, `**/*.test.*`, `**/*.spec.*`; matrixPath unchanged.
- Rationale: stack not chosen, so stack-agnostic conventional globs written explicitly. Reversible default.
- Revisit at HG-2 once architecture pack fixes the stack; log new DEC if globs change.

## DEC-003 — Stack and scaffold shape (2026-12-10) — SUPERSEDED by DEC-012
- Decision: Python 3 stdlib + pytest; `src/` library + CLI, `tests/`. Reversible default.
- Rationale: brief names no stack (Q11 open); small, no-dependency, data is CSV/JSON. Revisit if client answers Q11.
- Blast radius: low. Globs from DEC-002 already cover `src/**` and `tests/**`.

## DEC-004 — Timestamps normalised to UTC on arrival (2026-12-10)
- Decision: convert every incoming `completed_at` to UTC on arrival. Display in the learner's `timezone`. Client re-export not required.
- Dates: ISO `Z` rows read as-is. `dd/mm/yyyy` rows read day-first (evidence: values such as `30/11/2026`). Zone-less rows read as wall-clock in the learner's timezone.
- ASSUMPTION: zone-less rows are learner-local wall-clock. Not verifiable from data; confirm with the client's first real sample.
- Blast radius: certificate dates and any cross-timezone ordering. Covered by a test (to be written first).

## DEC-005 — Progress record key and duplicate rule (2026-12-10) — APPROVED by owner Dipak-Mourya
- Key: learner_id + course_id + module_id. Learner ID alone is not the key: it would collapse 1,428 rows into 390 records.
- Duplicates: when two rows share a key, the latest `completed_at` wins. The earlier row stays in the audit log.
- Evidence: 64 keys have duplicates. All 64 differ in pct or time, and look like progress snapshots (e.g. L-017 M1: 20% then 40%, three minutes apart).
- Check: once `completed_at` is parsed correctly (dd/mm for slash rows, ISO otherwise), 0 pairs show pct going down. An earlier check that showed 3 decreases was a sorting error on mixed date formats, not data.
- Blast radius: progress percentage and completion. Test first.

## DEC-006 — Certificate content and eligibility (2026-12-10) — APPROVED by owner Dipak-Mourya (public verification page excludes the score, see DEC-013 D3)
- Certificate shows: assessment score and completion date.
- Certificate does NOT show: completion percentage. A completed learner is always 100% by rule, so it adds nothing. Percentage stays in the admin progress view.
- No certificate is issued when the assessment score is missing.
- Evidence: 0 learners have their final mandatory module at 100% with no score in this export. The case can still happen in future imports.
- Dependency: if the client answers Q1 with "no assessment required", this decision is revisited. The certificate would then show completion date and course only.

## DEC-007 — Import validation and audit rules (2026-12-10) — stated by owner Dipak-Mourya
- Validate every row before writing, and again at the database boundary (score 0 to 1, percentage 0 to 100).
- On an update with invalid or missing values, keep the previous valid value. Log the rejected value and reason.
- Do not overwrite existing valid values with blank or invalid ones. Blank is valid for non-assessment modules.
- Keep an audit log of changes, rejections and reasons (old value, new value, import ID, timestamp, actor).
- Audit data includes learner names: the developer JSON viewer is limited to admins and developers, with masking where possible. The viewer is a separate story.
- Retain valid rows per row, not per learner: one invalid row does not block a learner's other valid rows.

## DEC-008 — Client answers recorded (2026-12-10) — source: client via ask_client, Q1 to Q10
- **Pass mark: 0.70** (70%). Not 0.40. Completion = all mandatory modules done AND final assessment score >= 0.70. Supersedes every 0.40 reference in these files.
- **Enrolled version:** the version on the learner's earliest row. Later rows stamped "3" are an export error from the version 3 release (16 Nov 2026, midnight IST). Resolves the 21 conflicting learners (e.g. L-007, L-015, L-016). Earliest row requires correct parsing of mixed date formats (DEC-004).
- **M9:** not a module in any version. Excluded from progress and completion. Affected learners (8 rows): L-081, L-085, L-131, L-153, L-190, L-283, L-364, L-378. Client to review.
- **Progress:** recalculated by us from mandatory modules of the enrolled version. Optional modules never count. Export `pct_complete` ignored (client agrees: over 100 is impossible).
- **Withdrawal (refund):** withdrawn learner never holds a certificate and is excluded from completion numbers. Withdrawal after completion is allowed.
- **Corrections:** admin-only (client preference). A name correction reissues the certificate with the SAME certificate ID, logs the change, and the old PDF stops being valid. Supersedes the "new ID on revoke and reissue" plan.
- **Verification:** public page by certificate ID only. Shows name, course, issue date. No email, no scores. Revoked or replaced certificates do not verify. No lookup by Learner ID.
- **Learner access:** learners see their own scores behind normal login. Login method not yet defined (OPEN, see F-3).
- **Courses:** PM-101 only for now. Data model must allow adding courses without rebuild (client preference).
- **Admin view:** Name, Learner ID, Timezone, Enrolled Version, Module Completion, Completion Date, Score, Percentage, Status, plus Course and Certificate ID. Status includes Withdrawn.
- **Public view:** Name, Course, Issue Date only.
- **Completion date display:** learner's local date, using the timezone on their profile. Consistent with DEC-004.
- Corrections, withdrawal and verification interact with DEC-006 and DEC-007; see DEC-009.

## DEC-009 — Open conflicts and owner review (2026-12-10) — RESOLVED as defaults by DEC-013/DEC-014 (F-1 = D2, F-2 = D1, F-4 = D3, F-5 = D16). F-3 = DEC-010 to DEC-012. F-6 to F-8 = reply drafted in Client_Questions.md
- **F-1 (conflict):** Q4(b) says existing certificates stay valid unless an admin revokes. Q7 says a refund should revoke the certificate. Which rule applies? Options: (a) auto-revoke on refund, logged; (b) admin revokes manually. Owner recommendation: (a), because the client's stated intent is "never holds a certificate" after a refund.
- **F-2 (open):** final assessment module per version. Client said to check `course.json`, which marks no assessment. Current inference (M3, M5, M7) is from where scores appear. Needs confirmation.
- **F-3 (open):** how learners sign in to see their own scores. Login method undefined. Blocks the learner portal.
- **F-4 (conflict with DEC-006):** DEC-006 says the certificate shows score and completion date. The client's public verification shows no scores. Does the PDF certificate show score? Needs confirmation.
- **F-5 (internal check):** learners who enrolled on version 1 or 2 but whose rows are all stamped "3" cannot be detected by the earliest-row rule. Check the data before build.
- **F-6 (reply owed):** client asked us to explain in plain terms what adding a course involves. Our answer is pending.
- **F-7 (reply owed):** client asked us to say what `pct_complete` means in the export, based on what we see. Our answer is pending.
- **F-8 (reply owed):** client asked which import columns we see and whether any email or date of birth is present. None present. Columns: learner_id, learner_name, timezone, enrolled_version, module_id, completed_at, assessment_score, pct_complete, enrollment_status.
- **Owner decisions still open:** O1 stack (DEC-003 superseded), O2 admin accounts, O3 to O9 (see Business_Review.md section 4). Also: DEC-003 is superseded by the web-app scope.

## DEC-010 — Learner sign-in direction (2026-12-10) — owner Dipak-Mourya approved goal, client answered
- Goal: reuse the learner's existing platform login (client preference, not a rule). No new learner passwords, no learner emails needed.
- Client does not know whether the platform supports single sign-on or an API. Client will connect developers with their IT or platform team once told what is needed.
- Fallback: one-time email code. Acceptable to the client, but needs learner emails. Client will confirm what can be shared first.
- Status: NOT BLOCKING the admin portal, CSV import, verification page or certificates. Blocks the learner login (F-06 learner score view) only.
- Open: list of technical questions for the client's IT team (OIDC/SAML/API, test environment, claims returned, who owns it).
- Public verification (certificate ID) needs no login and can be built now.

## DEC-011 — Learner sign-in: client approval (2026-12-10) — client answered F-3c
- Approved by client (conditional): host the portal under the Brightpath domain and reuse the existing Brightpath login. Condition: Brightpath IT confirms the platform supports it.
- Fallback approved by client (preference, not a rule): one-time email code (OTP), using each learner's registered email mapped to Learner ID. Client must confirm with IT how the mapping is shared.
- Constraint from client: learner emails are used ONLY for sign-in. Never shown, exported or reused.
- Constraint from client: the public certificate verification page stays open, no login.
- Implication: the portal URL and hosting depend on the Brightpath domain, which is a deployment decision for the owner (O1).
- Open: IT confirmation of platform login support; email-to-Learner ID mapping format; test environment. The question was put to the client, who will relay to IT. Our questions went to the client, not directly to their IT team (the tool reaches only the client).

## DEC-012 — Stack (O1) and learner authentication approach (2026-12-10) — owner Dipak-Mourya
Supersedes DEC-003 (Python CLI/library) and replaces the Python/SQLite recommendation in Business_Review O1.

**Stack (proposed, approved to proceed):**
| Layer | Technology | Purpose |
|---|---|---|
| Frontend | Next.js + TypeScript | Learner and admin portals |
| Backend | Fastify + TypeScript | REST APIs and business logic |
| Database | PostgreSQL | Learners, courses, scores, certificates, audit logs |
| Admin authentication | JWT + secure HTTP-only cookies | Admin login |
| CSV processing | Papa Parse or csv-parse | CSV upload and validation |
| PDF generation | Playwright | Certificates from HTML templates |
| Validation | Zod | Request and data validation |
| Testing | Vitest + Fastify inject | Unit and API integration tests |

**Hosting and deployment — UNCONFIRMED (pending Brightpath IT):**
- Hosting provider: unconfirmed.
- Deployment ownership (who deploys and runs it): unconfirmed.
- Domain configuration (client proposed hosting under the Brightpath domain, DEC-011): unconfirmed.
- Rule: implementation must not depend on a specific hosting provider. Configuration through environment variables; no provider-specific services or SDKs in code. Containerisable build.

**Learner authentication:**
- Primary: reuse the existing Brightpath login, only if Brightpath IT confirms secure integration is supported.
- Fallback: one-time email verification (OTP), if existing login integration is not supported.
- Learner email addresses are used for authentication only, mapped to Learner ID. No other use: not displayed, not exported, not in audit-log views, not in analytics.
- Email-to-Learner ID mapping: UNCONFIRMED, pending Brightpath IT.
- Rule: implementation must not depend on a specific authentication method. Build the learner session behind a replaceable interface (an `AuthProvider` boundary), with the OTP and platform-login providers as interchangeable implementations. Admin login (email and password, JWT cookie) is separate and unaffected.

**Public certificate verification:** accessible with no login, by certificate ID only (DEC-008).

**Consequences**
- The learner score view cannot be completed until authentication is confirmed. Admin portal, CSV import, certificate generation and public verification are not blocked.
- Test authentication with a fake provider until IT confirms.
- [NEEDS-OWNER] Brightpath IT confirmation of: platform login support (and standard), test environment, email-to-Learner ID mapping format, hosting and domain ownership.
- DONE (DEC-013 D17): `.ai-first/config.json` globs updated. Original note: log a DEC when changed (DEC-002 set Python-neutral globs, which still match `src/**` and `tests/**` but not a `apps/**` monorepo layout).

## DEC-013 — Recommended solutions adopted as defaults before build (2026-12-10) — ADOPTED AS DEFAULT, owner Dipak-Mourya may override any item
Rule used: purely technical, reversible items are taken as defaults and logged. Items touching scope or client commitment are marked CLIENT-CONFIRM and stay open until the client answers; the build proceeds behind a setting or interface so a different answer is cheap.

| # | Decision | Reason | Reversible? | Status |
|---|---|---|---|---|
| D1 | **Final assessment** is the last mandatory module of each version (M3 v1, M5 v2, M7 v3), stored as an `is_assessment` flag in the course data. Eligibility code reads only the flag. | Scores appear only on those modules. A data flag means a wrong guess is a one-line data fix, not a code change. | Yes | CLIENT-CONFIRM (client asked us to check `course.json`; reply drafted) |
| D2 | **Refund / Withdrawn revokes the certificate automatically**, logged, only an admin can reverse. | Client: a withdrawn learner "never holds a certificate" (Q4a, Q7). Automatic revoke makes that rule hold without relying on someone remembering. Resolves Q4b vs Q7 in favour of Q7. | Yes (setting) | CLIENT-CONFIRM |
| D3 | **Certificate (PDF) shows: name, course, issue date, certificate ID, assessment score** (DEC-006 stands). The **public verification page shows only name, course, issue date** and the validity state. | Client's "no scores" applies to the public verification link (Q8, Q10). The certificate document the learner holds can carry the score, which the owner approved in DEC-006. Keeps both approvals true. | Yes (template flag) | CLIENT-CONFIRM |
| D4 | **Issue date** = the completion date of the last required step (final mandatory module or passing score, whichever is later), shown in the learner's local timezone; stored in UTC. | Client uses "issue date" and wants local date (Q10). Deriving it from the data keeps re-imports from changing it. | Yes | Default |
| D5 | **Score used** = the score on the final assessment module with the latest `completed_at`. | 28 learners have more than one score. Latest matches DEC-005 (latest wins). | Yes | Default |
| D6 | **Pass check uses whole hundredths**: store score as integer 0 to 100, pass is `score >= 70`. | Avoids float errors such as 0.7 vs 0.70000001 at the boundary. 0.69 fails, 0.70 passes. | Yes | Default |
| D7 | **Certificate ID** = random, unguessable (not sequential), unique, never reused. | Verification is public by ID only. A sequential ID would let anyone enumerate certificates. | No after issue | Default |
| D8 | **Certificate generation**: HTML template rendered to PDF (Playwright). PDFs are regenerated from data, with a version number; verification checks the database state, not the file. | The old PDF must stop being valid on correction (Q4c). Checking the database makes that true even if someone keeps an old file. | Yes | Default |
| D9 | **Admin accounts**: first admin seeded from environment variables, passwords hashed with argon2, HTTP-only SameSite cookie, CSRF protection, login rate-limit and lockout, one role. No self sign-up. | Brief gives email and password login. No secrets in git (kit rule 5). Smallest design that meets "separate /admin with login". | Yes | Default |
| D10 | **Admin edit rules**: edits to name, score, percentage, status are audit-logged with old value, new value, actor, reason. Percentage edit is a flagged override and never affects eligibility. Score edit that drops below 70 or removes the score revokes the certificate; one that reaches 70 issues one. Only admins can move a Withdrawn learner back, with a mandatory reason. | Percentage is recomputed (DEC-008), so an edit must not decide certificates. Score is the real gate, so editing it must move the certificate with it. A reason keeps the permanent-withdrawal rule auditable. | Yes | Default |
| D11 | **Import cannot reactivate** a withdrawn learner. Such rows are rejected and logged. | Requirement 3: only admins change a withdrawn status. | Yes | Default |
| D12 | **Learner self-withdrawal** sets the same Withdrawn status, is permanent, idempotent, requires a confirmation modal, and revokes any certificate (D2). | Requirement 3 and Q7. One status means one set of rules. | Yes | Default |
| D13 | **Search and paging**: server-side search (learner ID, name), page size 25, "load more" uses the same query and page cursor as pagination; total counts always match the filter. | "Search and pagination work correctly together" is only provable if both use one query contract. | Yes | Default |
| D14 | **Learner lookup, public**: none. Learners reach their own record only after sign-in. Learner sign-in sits behind an `AuthProvider` interface; a fake provider is used in tests until Brightpath IT confirms. | Q5 and DEC-011/012. Avoids guessable-ID enumeration, and keeps the build independent of the unconfirmed method. | Yes | Default |
| D15 | **Repo layout**: `apps/web` (Next.js), `apps/api` (Fastify), `packages/domain` (pure rules: progress, eligibility, validation, no I/O), `db/migrations`. | Putting the rules in a pure package means the business logic is unit-testable without a database or server, which is what the test requirements ask for. | Yes | Default |
| D16 | **Held learners**: learners whose version cannot be settled by the earliest-row rule are held with no certificate and listed in the import summary. | Q2: earliest row is the real version. Where it cannot be determined, guessing risks a wrong certificate. | Yes | Default |
| D17 | **`.ai-first/config.json` globs** extended to the new layout (see config diff). | DEC-002 globs would not match `apps/**` or `packages/**`, so the kit's trace rules would miss the code. | Yes | Done |

CLIENT-CONFIRM items D1, D2, D3 go to the client as one reply. Brightpath IT items (hosting, login, email mapping) stay as in DEC-012.

## DEC-014 — Owner delegation and approval of defaults (2026-12-10)
- Owner Dipak-Mourya instructed the AI to answer the open owner questions on the owner's behalf and update all files so implementation can start.
- Applied: DEC-013 D1 to D17 are APPROVED as the working decisions, under the owner's instruction. The owner can override any item; an override needs a new DEC.
- Not delegated and NOT done: **HG-1 sign-off**. The AI never passes a gate. The Scope Lock stays unsigned until the owner signs it with teach-back.
- Still needs the client: D1, D2, D3 (one reply drafted in `Client_Questions.md`). Build proceeds with the defaults behind data flags and settings so a different answer is a small change.
- Still needs Brightpath IT (via the client): hosting, domain, login method, email-to-Learner ID mapping, test environment. Build is independent of these (DEC-012).
- Risk accepted by the owner: code written under D1 to D3 may change if the client answers differently.

## DEC-015 — HG-1 Scope Lock signed (2026-12-10)
- Gate Owner Dipak-Mourya filled the sign-off line in `docs/stage0/Scope_Lock.md` (date 10-12-2026). Evidence: file on disk.
- Teach-back, required by the gate, is not recorded anywhere. [UNVERIFIED]
- Build may start with the failing domain tests (T-01 to T-06, T-11, T-12). D1 to D3 still await client confirmation.

## DEC-016 — Domain rule defaults used by the first failing tests (2026-12-10) — owner delegation (DEC-014)
- Module completion: a module row counts as completed when `completed_at` is present. Every row in the export has it (checked: 0 blank). `pct_complete` is not used (Q9).
- Progress percent: `floor(completed mandatory / total mandatory * 100)`. Floored, never rounded up, so no learner shows 100% early.
- Duplicate rows for the same module count once (DEC-005).
- Score: parsed as an exact decimal from 0 to 1 with at most two decimals, then stored as whole hundredths (`0.70` to 70). Anything else is invalid, including `70`. Pass is hundredths >= 70 (D6).
- Latest assessment row wins for the score (D5).
- Enrolled version: earliest `completed_at` instant, compared as real time (not text). Zone-less timestamps are read in the learner's timezone (DEC-004). If the earliest rows disagree, no version is returned and the learner is held (D16).
- Row validation: learner ID `L-` plus three digits; enrolled version must exist in the course; percentage integer 0 to 100; module not in the version is "excluded" and reported, not rejected (Q3, T-12).
- Ineligibility reason codes: `withdrawn`, `mandatory module incomplete`, `score missing`, `score invalid`, `below pass mark`.
- Not yet verified with the client: the `completed_at` presence rule, and the assumed final-assessment flags M3, M5, M7 (D1, awaiting client).

## DEC-017 — Two design corrections found by running the rules on the real export (2026-12-10) — owner delegation (DEC-014)
1. **A bad `pct_complete` no longer rejects a row.** DEC-007 said to reject out-of-range percentages; DEC-008 (client Q9) says the field is ignored. Rejecting 37 rows discarded real completions: 13 learners dropped from eligible (199) to incomplete (186). New rule: a bad percentage is a **warning**, the value is dropped, the row is kept. Supersedes the percentage part of DEC-007. Score rules are unchanged (a bad score still rejects the row).
2. **Module membership is checked against the learner's resolved version, not the row's stamp.** The client said the stamp is unreliable (Q2). `validateRow(course, row, resolvedVersion)`.
- Evidence (real export, 1,428 rows, 390 learners; TS rules agree with an independent Python count): rows ok 1,406, excluded 22, rejected 0; warnings 37 (percentage over 100). Learners: **199 eligible, 34 below pass mark, 141 mandatory module incomplete, 16 withdrawn.** Assumes M3, M5, M7 are the final assessments (D1, unconfirmed) and that a row with `completed_at` is a completed module (DEC-016).
- **Newly found, for the client:** 14 rows are module M3 (a version 1 module) for learners whose earliest row says version 2 or 3. They are excluded. Either the earliest row's stamp is wrong too, or the module row is. Affects learners whose earliest version is 2 (13) or 3 (1). Ask the client which is correct before any of these learners is certified. Eligibility for them is currently decided without those rows.
- Not 24 hours of data to hold: 0 learners are held for an unresolved version in this export.

## DEC-018 — Owner decisions on A1 to A9, B1 to B10, and AI authority (2026-12-10) — stated by owner Dipak-Mourya
Three lists are kept apart on purpose: CONFIRMED, ASSUMPTION (working position), UNRESOLVED.

### CONFIRMED (decided by the owner, or answered by the client and recorded earlier)
- A1 Commit planning documents on `feat/domain-rules` in a separate commit. Never commit `.ai-first/` runtime files.
- A2 Build the database and CSV import (F-08, F-05), test first.
- A3 Tests use a disposable PostgreSQL container in Docker. Independent, repeatable, isolated.
- A4 First admin email: owner will provide it. Credentials generated at setup, never committed, never logged.
- A5 Feature branches and PRs only. Never push `main`. Owner supplies the GitHub org and repo name before any remote is added.
- A9 Learner self-withdrawal requires learner sign-in. Tests use a fake auth provider until Brightpath confirms integration.
- Stack: Next.js, Fastify, PostgreSQL (DEC-012). Hosting and deployment remain unconfirmed.
- Client answers Q1 to Q10 and F-3 (DEC-008, DEC-010, DEC-011): pass mark 70, earliest-row version, mandatory-only progress, admin-only correction, public verification shows name, course, issue date.

### ASSUMPTION (owner accepted my recommendation as the working position; CLIENT HAS NOT BEEN ASKED YET, message not delivered)
| # | Working position | Impact if the client says otherwise |
|---|---|---|
| B1 | Final assessment is the last mandatory module (M3 v1, M5 v2, M7 v3), stored as the `is_assessment` data flag | Change data flags only, no code change |
| B2 | Withdrawn revokes the certificate automatically, logged, admin-reversible | Switch one setting, or move revoke to a manual admin action |
| B3 | Certificate shows score; public verification page does not | Template flag |
| B4 | Adding a course needs a definition, a course column and a pass mark | None (explanation only) |
| B5 | `pct_complete` ignored; progress recomputed | None (client already agreed in Q9) |
| B6 | Import has no email or date of birth column | None (fact from the file) |
| B7 | M9 rows (L-081, L-085, L-131, L-153, L-190, L-283, L-364, L-378) excluded | Include them if M9 is a real module |
| B8 | The 14 M3 rows on version 2 or 3 learners are excluded; those learners are judged on their earliest-row version | May change eligibility for up to 14 learners |
| B9 | Learner self-withdrawal means Withdrawn, same rules as B2 | Withdrawal rule changes |
| B10 | `dd/mm/yyyy` rows are day-first; zone-less rows are learner-local time | Re-parse the 40 non-ISO rows |

### UNRESOLVED (not decided, nothing assumed)
- Brightpath IT: single sign-on or API support, standard used, test environment and test accounts, email-to-Learner ID mapping, hosting provider, deployment ownership, domain. Preferred: existing Brightpath login; fallback: one-time email code, subject to confirmation. **Learner authentication is not implemented until these are confirmed.**
- A6 HG-1 teach-back: pending until the owner personally confirms. Not marked complete.
- A7 Exam record: the owner will complete model usage and timing from their notes. The AI does not invent it, and does not claim the exam requirements are met.
- A8 `prompts accept`: the owner will run it in PowerShell. Pending until verified with `prompts status`.
- A4 Admin email and A5 GitHub org and repo name: pending from the owner.

### AI working authority (owner instruction)
1. Routine technical choices: simplest reliable, maintainable option. Do not ask about minor details.
2. Architecture, database design, validation, API structure, testing, code layout: engineering judgement.
3. Unclear requirement: write an ASSUMPTION and its impact.
4. Business rules (eligibility, scoring, refunds, withdrawal, learner access, data interpretation): never invent or silently change a confirmed requirement.
5. A missing decision that materially affects the build: list options, recommend one, ask the owner.
6. Keep confirmed, assumption and unresolved apart in this log.
7. Never mark a task, test, command or approval complete unless verified.
8. Per feature: review requirements; list positive, negative and edge cases; write independent tests first; implement; run; fix; review security, validation and business logic; update docs and this log; commit only relevant approved changes.

## DEC-019 — Import planner (F-08, F-05) rules and evidence (2026-12-10) — technical decisions under owner authority (DEC-018)
Pure function `planImport(course, existingState, rows)`; no storage. The caller applies the plan in one transaction and writes the audit.

**CONFIRMED (from earlier decisions, implemented as written)**
- Key learner + course + module; latest `completed_at` wins (DEC-005). Valid values are kept when a row is invalid; blank never overwrites a stored score (DEC-007). An import never reactivates a withdrawn learner (D11, DEC-013). A bad `pct_complete` is a warning, not a rejection (DEC-017). Learner version = earliest row, or the stored version (DEC-008).

**ASSUMPTION (technical or interpretive, reversible; no client answer exists)**
| Rule | Impact if wrong |
|---|---|
| Same learner, same module, same `completed_at` in one file: the later line wins | Only affects exact-tie duplicates |
| A stored learner's different name in an import is NOT applied; noted in audit ("name differs, kept existing") | Name corrections must come from the admin edit dialog (F-09) |
| A stored learner's timezone and version are never changed by an import | A real version change needs the Q2 hold-and-review path |
| A row older than the stored record is skipped, not applied | A genuine back-dated correction needs the admin edit |
| An import row `withdrawn` for an active learner marks the learner Withdrawn (refunds arrive in the export) | If withdrawal must be admin-only, change to reject and flag |
| A malformed line (wrong field count, unterminated quote) is reported with its line number and does not stop the file; a wrong header rejects the whole file | Policy choice |

**Evidence (real export, 1,428 rows)**: parsed 1,428, malformed 0. First import: added 1,325, skipped 103 (81 superseded duplicates, 22 excluded module rows), failed 0, held 0; learners 390 (16 withdrawn). Second import of the same file: unchanged 1,325, added 0, updated 0, no learner changes. Mutation checks: reactivation allowed, blank overwrites score, older row overwrites newer, earliest duplicate wins — each makes a test fail. 106 tests, coverage 99.7% statements, 97.6% branches. An earlier mutation run was invalid because my own restore script corrupted the file; it was detected, repaired and rerun before anything was reported.

**Known gaps (not yet built or tested)**
- No storage: PostgreSQL in Docker is not available yet. The Docker engine is not running on this machine (`dockerDesktopLinuxEngine` pipe missing). Database tests (constraints at the DB boundary, transactions, concurrent import) are not written.
- CSV malformed lines are returned by `parseCsv`, not by `planImport`; the endpoint must include them in the admin summary.
- No length or control-character limit on learner names yet.
- Spreadsheet-formula neutralisation (`=`, `+`, `-`, `@`) belongs where names are exported or rendered; not built.

## DEC-020 — Certificate issuing and public verification (F-02, F-03) (2026-12-10) — technical decisions under owner authority (DEC-018)
Pure functions only: `planCertificates`, `verifyCertificate`, `generateCertificateId`. No storage, no PDF, no HTTP yet.

**CONFIRMED (earlier decisions, implemented as written)**
- Eligibility: all mandatory modules + final assessment >= 0.70, never for withdrawn learners (client Q1, Q4a; DEC-008).
- Public verification: by certificate id only, no login, shows only name, course, issue date; revoked certificates do not verify (client Q8, Q10).
- Corrections keep the same certificate id; the old document stops being valid (client Q4c) — the `version` field and the "superseded" result make this possible. The correction action itself (F-04) is NOT built.
- Issue date shown in the learner's timezone (client Q10, DEC-004).

**ASSUMPTION (awaiting client; reversible)**
| Rule | Impact if wrong |
|---|---|
| B2/D2: a withdrawn learner's active certificate is revoked automatically | Move revoke to a manual admin action: one branch in `planCertificates` |
| B3/D3: the certificate holds the score; verification never shows it | The score is stored but never returned by verification, so only the certificate template changes |
| B1/D1: final assessment = flagged module (M3, M5, M7) | Data flag only |
| Issue date (D4) = the latest completion among the mandatory modules; for the assessment, the time of the scored row that decided the result | If the client means "date the score was entered" or "today", change one function |
| An eligible learner whose earlier certificate was revoked is NOT reissued automatically; flagged `needs-admin` | Auto-reissue would undo a deliberate admin revoke |
| A score that falls below the pass mark revokes the certificate (D10) | Same branch as withdrawal |
| Unresolved version: hold, never revoke and never issue | Protects a valid certificate from a data glitch |

**Design choices (technical)**
- Id: `CERT-XXXX-XXXX-XXXX-XXXX`, 80 random bits from the platform CSPRNG, Crockford alphabet (no I, L, O, U). Not sequential, so it cannot be enumerated. Uniqueness is checked against existing ids with up to 5 retries, then it fails loudly; the database unique constraint must also enforce it (not built).
- Verification: malformed ids are rejected before any lookup and look identical to unknown ids (no probing oracle). A presented document version lower than the current one gives "superseded"; higher gives "not_found". A revoked certificate returns no name.
- A trailing newline or spaces in a pasted id are trimmed (accepted); a newline inside the id is rejected.

**Evidence**
- 174 tests, 11 files, `tsc` clean; statements 99.79%, branches 97.44%.
- Real export (planner output fed to the certificate planner): **199 certificates issued**, 0 held, 0 revoked; all ids unique; 0 for withdrawn learners; lowest score 70; issue dates 2026-07-16 to 2026-12-09. A second run changes nothing (199 unchanged). Matches the independent Python count (199).
- 12 mutation checks, each makes a test fail: reissue when active exists, never revoke on withdrawal, revoke on version hold, auto-reissue after revoke, skip id collision check, revoked still valid, old version still valid, leaking the score, issue date in UTC not learner timezone, querying the store before the format check, 9 bytes of entropy, optional modules moving the issue date. All files verified identical to backup afterwards.
- One test of mine was wrong, not the code: it expected a trailing newline to be rejected while the same file says input is trimmed. Fixed the test and added an embedded-newline case.

**Known gaps (not built or not tested)**
- No storage, so no database unique constraint, no transaction around issuing, and no concurrency test (two runs issuing at once).
- No audit entries are produced for issue or revoke yet (the planner returns actions; the caller must audit).
- No PDF, no HTML certificate, no print layout. No public HTTP endpoint or page. No rate limit on verification.
- F-04 correction (same-id reissue with version bump) and revoke-by-admin are not built.
- `issued_at_ms` for the real export is the last mandatory completion, which for some learners is a date long before the pass was recorded: unconfirmed with the client.

## DEC-021 — PostgreSQL schema and transactional import (F-08, F-10 storage) (2026-12-10) — technical decisions under owner authority (DEC-018)
Scope: `db/migrations/001_init.sql`, `apps/api/src/db/*` (migrate, course, state, importRepo). No HTTP endpoint, no auth, no UI yet.

**CONFIRMED (earlier decisions, now enforced in the database)**
- Key learner + course + module (DEC-005). Score is whole hundredths 0 to 100 (D6). A withdrawn learner is never reactivated by an import (D11); only an admin transaction that sets `app.allow_reactivation` may (O5). Audit log is append-only (DEC-007, T-21). Learner emails are not stored (DEC-011/012). Courses are data (client Q6).

**Technical choices (reversible)**
- One active certificate per learner and course is a partial unique index, so concurrent issuing cannot double-issue. A revoked certificate needs a reason; an active one cannot have one. Certificate id format is checked in SQL as well as in code.
- A module may be flagged `is_assessment` only if mandatory, and at most one per version (D1 as data).
- `applyImport` runs one transaction: run record, learners, enrollments, progress, audit. Any error rolls everything back. Progress upserts only move forward in time and a null score never erases a stored one, so a stale or forged plan cannot break the rules. An existing learner's name and timezone are never changed by an import.
- Migrations run once each, in order, under an advisory lock.
- Tests start ONE disposable `postgres:16-alpine` container on a random local port with a throwaway password, build a fresh schema per test, and remove the container afterwards. Verified: no `sr03-test-*` container remained after any run.

**ASSUMPTION**
- `import_runs.actor` is a text label (an admin email once admin login exists). No admins table yet.
- `module_progress` stores no raw `pct_complete` (ignored per Q9), so the audit log does not keep the raw export percentage either. Only a warning entry is written.

**Evidence**: `apps/api`: 2 files, **52 tests passed** on a real PostgreSQL 16 container; `tsc` clean; statements 97.85%, branches 92.5%. Domain package unchanged at 174 tests. Mutation checks on the SQL and repository (9): stale plan overwrites newer, no transaction, import overwrites name, no reactivation trigger, no one-active-certificate index, audit TRUNCATE allowed, score range dropped — each fails a test (1 to 4 failures). Two survived the first run: (R2) a blank score erasing a stored score — a real test gap, fixed by a new test, the break is now caught; (R5) removing the application's empty-actor check — an equivalent mutant, the database `CHECK` still refuses it and nothing is written. Files verified identical to backup after each run.

**Known gaps**
- No HTTP layer, no authentication, no admin accounts, no password hashing, no rate limit.
- Certificate and audit writes for issuing and revoking are not in the repository yet (only the import path is).
- Concurrency covered for two simultaneous imports only; not for import vs admin edit.
- Backup, retention and connection-pool sizing for production are not decided (hosting unconfirmed).
- Migrations have no down-migration.

## DEC-022 — Certificate correction and admin edits (F-04, F-09), rules and storage (2026-12-10) — technical decisions under owner authority (DEC-018)
Scope: `packages/domain/src/{certificate-admin,admin}.ts`, `apps/api/src/db/adminRepo.ts`, migration `002_percentage_override.sql`. No HTTP, no login, no UI yet.

**CONFIRMED (earlier decisions, implemented as written)**
- A correction keeps the certificate id and raises the version; the old document verifies as superseded (client Q4c, D8). Only an admin may correct (client preference, DEC-008). Every edit is audited with actor, reason, old and new (D10, DEC-007). A score that falls below 0.70 revokes the certificate; one that reaches 0.70 issues it (D10). Percentage is an override that never decides eligibility (O3). Withdrawal revokes (D2). Only an admin may undo a withdrawal, with a reason (O5).

**ASSUMPTION (reversible; no client answer)**
| Rule | Impact if wrong |
|---|---|
| A reason is mandatory for EVERY admin edit, not only for reactivation | Drop the check for ordinary edits |
| A score edit while still passing reissues the certificate (same id, version +1, new score) | The certificate would keep the old score |
| After a revoke, an admin score edit that reaches 0.70 issues a NEW certificate with a NEW id; the revoked one stays revoked | Alternative: reuse the old id |
| Reactivating a withdrawn learner never issues a certificate by itself; an admin must run issuing/edit | Auto-issue on reactivation |
| Name rules: trimmed, 1 to 120 characters, no control characters | Limits are arbitrary defaults |
| The score edit changes the one stored assessment row for the learner (one row per module, DEC-005) | n/a |
| Name edits are not applied to a learner's issued certificate unless the certificate is active and the learner still eligible (otherwise the certificate is left as is or revoked by the rule) | A held learner keeps the old name on the certificate |

**Technical choices**
- `applyAdminEdit` is one transaction. It locks the learner row (`FOR UPDATE`), refuses a stale plan (name, status, score or certificate version changed since the plan was made), applies learner, score, percentage override, certificate and audit, and rolls everything back on any error. The audit actor is the authenticated actor, never a value taken from the plan.
- A reactivation sets `app.allow_reactivation` for that transaction only, and sets it off again immediately after the update.
- The domain rules also refuse non-admin actors, so a missing check in a caller does not open the door.

**Evidence**
- Domain: 246 tests, 99.85% statements. Break-it checks on the rules: 11, each fails a test (an attempt at one was invalid: its pattern appeared twice so the code was not changed, and I redid it properly).
- Database: `apps/api` 74 tests on PostgreSQL 16, statements 98.9%, branches 90.1%. Break-it checks on `adminRepo`: 9 run. Caught at once: non-admin allowed, reactivation override never set, no rollback, audit actor from the plan. Survived at first and fixed with tests: no row lock, no stale-name check, no certificate version guard. Survived and judged equivalent: (D6) switching the override off right after the update, because `SET LOCAL` already ends with the transaction; (D9) skipping the admin check in the manual revoke, because the domain `revokeCertificate` repeats it.
- Three of my own domain tests were wrong and fixed (two passed `undefined` through a helper with default parameters, one searched the whole result instead of the audit). One of my concurrency tests was not concurrent (the second database connection opened slowly, so the first edit had finished); it now plans both edits first, and a separate test holds the row lock from another transaction. After the fix, removing the lock makes that test fail.

**Known gaps**
- No HTTP layer, no login, no session, no rate limit; `Actor` is built by the caller and nothing yet proves who the caller is.
- Issuing for ALL eligible learners (the batch planner) has no database writer yet; only an admin edit can issue.
- No admin edit for a learner's timezone or enrolled version (not asked for).
- Concurrency of an import against an admin edit on the same learner is not tested.
- The audit log has no index for lookup by learner yet.

## DEC-023 — HTTP API (admin login, sessions, import, edit, verification, learner withdrawal) and audit-log page deferred (2026-12-10)

**Owner decision (CONFIRMED, relayed by the owner on 2026-12-10):** finish the backend now and open a PR. The audit-log page/endpoint is NOT built in this pass (scope cut). Learner portal UI and end-to-end tests are also not started in this pass.

**Technical choices (under DEC-018 authority)**
- Server-side sessions instead of the JWT noted in DEC-012: random 256-bit token in an HttpOnly, SameSite=Strict, Secure cookie; only its SHA-256 is stored; 8 h expiry; logout deletes the row at once. Reason: instant revocation, nothing to leak from the database.
- scrypt (Node built-in, cost stored in the hash) instead of argon2: no native dependency. Minimum password 12 characters.
- Login rate limit: 5 failures / 15 min per email (any IP) plus a wider per-IP cap; success clears the email counter; identical 401 for unknown email and wrong password. Counters are in memory, so ONE process only; a shared store is needed before scaling out.
- CSRF: SameSite=Strict plus JSON/CSV content types only. No token yet; revisit when the UI exists.
- Learner identity comes only from an injected `LearnerAuth`; with none configured the learner routes answer 503. No real learner authentication until Brightpath IT confirms (DEC-018).
- Public verification: per-IP rate limit, same answer for unknown and malformed ids, no cookies.
- Audit entries are still written for every import, edit, certificate issue/revoke and withdrawal (append-only table). Only the READ endpoint and page are deferred.

**Security review note:** a review reported that the failed-login path records only the IP counter. Checked against the file: both the email and IP counters are recorded. A multi-IP test was added anyway (5 IPs against one email locks it); removing the email counter makes it fail.

**Not built:** audit-log read endpoint/page (deferred), all UI, PDF certificate, CSV-injection neutralising on export, real learner sign-in, hosting, browser end-to-end tests.

**DEC-023 addendum (2026-12-10) — login race fixed.** Automated review found a check-then-record race on login: a parallel burst all passed the limit check before any failure was recorded. Confirmed with a failing test (30 parallel guesses, 30 evaluated). Fix: the attempt is recorded for the email and IP before any await and undone on success. Now at most 5 are evaluated; the other 25 get 429.

**DEC-023 addendum 2 (2026-12-10).** Review found a successful login cleared the whole email counter, wiping other requests' in-flight reservations. Fixed: a success releases only its own reservation and clears only SETTLED failures. Added config loading (`src/config.ts`: env only, secure cookies default on, no proxy trust by default), `src/main.ts` and `src/create-admin.ts` (random password shown once). Not run against a live server yet; `tsx` is not installed, so the `start` and `create-admin` scripts are UNVERIFIED.

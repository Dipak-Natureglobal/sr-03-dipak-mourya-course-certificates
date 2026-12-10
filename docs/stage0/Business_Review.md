# Business review before build — learner certification portal (2026-12-10)

Source: portal requirements message (Public Portal, Admin Portal, Withdrawal, Search, Edge cases, Testing). Status: **review only, nothing built.**
Evidence base: `starter/progress_export.csv` (1,428 rows, 390 learners), `starter/course.json`, DEC-001 to DEC-007.

## 1. What changed
- Scope grew from a CLI/library (DEC-003) to a **web application**: public portal, `/admin` with login, audit log page, CSV upload, edit dialog, search, pagination.
- **DEC-003 is no longer valid.** A stack and hosting decision is needed (see section 4, item O1). [NEEDS-OWNER]

## 2. Requirement to feature map (proposed matrix rows F-06 to F-12)
| F-ID | Feature | Source |
|---|---|---|
| F-06 | Public portal: Learner ID lookup, course list, View Certificate | Req 1 |
| F-07 | Admin login (email and password), `/admin` route, same listing | Req 2 |
| F-08 | CSV import with validation, upsert, summary | Req 2, DEC-005, DEC-007 |
| F-09 | Admin edit dialog (name, score, percentage, status) | Req 2 |
| F-10 | Audit log page | Req 2, DEC-007 |
| F-11 | Learner withdrawal, permanent, confirmation modal | Req 3 |
| F-12 | Admin search, pagination, infinite scroll | Req 4 |

## 3. Already decided (no client question needed)
- Key learner + course + module, latest `completed_at` wins (DEC-005). Certificate shows score and completion date, never percentage, and none without a score (DEC-006). Validate at import and database; keep previous valid values; audit rejections (DEC-007). UTC storage, learner timezone display (DEC-004).

## 4. Missing owner decisions (internal, with recommendation)
| # | Decision | Recommendation | Risk if skipped |
|---|---|---|---|
| O1 | Stack and hosting for the web app | **DECIDED (DEC-012):** Next.js + Fastify + TypeScript, PostgreSQL, Zod, Vitest. **Hosting, deployment ownership and domain: UNCONFIRMED**, pending Brightpath IT. Learner auth behind a replaceable interface: platform login primary, OTP fallback. | Hosting or auth hard-coded before IT confirms |
| O2 | Admin accounts: who, how created, reset | Seed the first admin from environment variables, never in git or code. Passwords hashed (argon2 or bcrypt). Session cookie, HttpOnly, SameSite, CSRF token on forms. One role: admin. No self-signup. Rate-limit login. | Account takeover, secrets in git |
| O3 | Edit dialog vs recompute rule: admin may edit **Percentage**, but DEC says percentage is recomputed from modules | Store admin edit as an override flagged `admin_override`, shown with a marker. Percentage never drives eligibility. Eligibility uses mandatory modules plus score only. | Admin edit silently makes or breaks a certificate |
| O4 | Editing **Score** after a certificate is issued | Edit that drops the score below pass or removes it: certificate is revoked automatically and logged. Edit that raises it issues one. Every edit audit-logged with old and new value and actor. | Valid-looking certificates with wrong scores |
| O5 | Editing **Status** | Admin may set active or withdrawn. Withdrawn to active allowed for admin only, with a mandatory reason in the audit log. Public learner can never set active. | Violates "only admins change a withdrawn status" |
| O6 | CSV import must not reactivate | An import row with `active` for a learner already withdrawn is rejected and logged. Import cannot change withdrawn status. | Bypasses the permanent-withdrawal rule |
| O7 | Search and pagination design | Server-side search plus paging with a page size (25). Infinite scroll as a "load more" over the same search result. One query contract, tested together. Search by learner ID, name. | Mismatched counts, duplicate rows on scroll |
| O8 | Certificate format | HTML page with a print-friendly layout and a unique certificate ID. PDF is out of scope this sitting. | Time overrun |
| O9 | Public view fields | Learner view: name, learner ID, enrolled version, per-module completion, completion date, score, status. Omit timezone from the public view. | Over-exposure |

## 5. Edge cases to cover (each becomes a test, written before code)
**Eligibility**
- Version conflict: 21 learners have rows under more than one `enrolled_version` (18 of them look otherwise eligible). Hold, no certificate, until Q2 is answered.
- Withdrawn with all mandatory done and passing: 10 learners. No new certificate (DEC, Q4a).
- 28 learners have more than one distinct score. Which score counts: latest by `completed_at`. Confirm.
- Score exactly 0.70 passes; 0.69 fails (client pass mark, DEC-008); 0, 1, blank, text, 1.01, negative are rejected or ineligible. Lowest score in the data is 0.43, so boundary tests use synthetic data.
- Optional modules incomplete: no effect. Mandatory module missing: no certificate.
- Module M9: flagged, excluded.
**Withdrawal**
- Double withdrawal request: idempotent. Withdraw then reload: stays withdrawn. Direct API call to reactivate: refused. Withdrawal of an unknown ID: not found with no data leaked.
**Import**
- Re-import of the same file changes nothing. Missing header or extra column: reject the file. Wrong encoding or BOM, quoted commas, empty file, very large file. Mixed date formats (DEC-004). Score above 1, negative percentage: row rejected, previous value kept. Partial success summary: added, updated, skipped, failed.
- CSV injection: cells starting with `=`, `+`, `-`, `@` are neutralised when shown or exported.
**Auth and access**
- `/admin` pages and APIs refuse anonymous and learner requests (not just hide the UI). Wrong password, locked-out repeat attempts. Logout invalidates the session. Direct URL to certificate of an ineligible learner returns not eligible.
- Learner ID lookup: enumeration risk (Q5). Rate limit lookups.
**Data consistency**
- Concurrent edit and import on the same row. Database constraints mirror application rules. Audit log is append-only: no edit or delete path for admins.
**Audit log**
- Every import row result, every edit, every login failure, every withdrawal and revoke is recorded with actor, time, old and new value. Names appear in logs, so the page is admin-only.

## 6. Ambiguities noted
- "Support infinite scrolling where appropriate" and "pagination" together: resolved in O7.
- "Percentage" editable but also "never shown on the certificate": consistent with DEC-006, handled in O3.
- "Same learner/course listing page" for admins: one shared view with admin-only controls.
- The requirement says "Learners can view certificates only if they completed and passed" but the pass mark is unconfirmed (Q1).

## 7. Client questions raised
Q1 to Q8 in `docs/stage0/Client_Questions.md`. Q5 to Q8 are new from this review.

## 8. Update after client answers (2026-12-10)
- Sections 4 and 5 are now resolved by DEC-008 to DEC-013. Each owner decision O1 to O9 maps to DEC-012 or DEC-013 D9 to D14, with the reason beside it.
- Pass mark is 70 (not 40). Boundary tests use 69 and 70.
- Still open: D1, D2, D3 (client confirm), hosting and learner login (Brightpath IT), HG-1 signature.

## 9. Business review confirmation (2026-12-10, owner Dipak-Mourya, DEC-018)
**Review status: CONFIRMED by the owner for build.** Build may proceed on every feature that does not depend on an unresolved item.

| Area | Status |
|---|---|
| O1 stack: Next.js, Fastify, PostgreSQL | CONFIRMED (DEC-012). Hosting and deployment UNRESOLVED |
| O2 admin accounts: seeded from env, hashed passwords, no secrets in git | CONFIRMED (D9). First admin email pending from the owner |
| O3 to O9 owner decisions | CONFIRMED as DEC-013 D1 to D17, except D1 to D3 which are ASSUMPTION pending the client (B1 to B3) |
| Edge cases in section 5 | CONFIRMED as the test scope; each becomes a test before code |
| Eligibility and certificate rules | CONFIRMED where the client answered (Q1 to Q10); B1 to B3, B7, B8, B10 are ASSUMPTION |
| Learner authentication | UNRESOLVED (Brightpath IT). Not implemented. Fake provider for tests only |
| Withdrawal | Self-withdrawal requires sign-in (A9). Rule details B2 and B9 are ASSUMPTION |
| HG-1 | Signature on file. Teach-back UNRESOLVED (owner to confirm personally) |

**Build order from here (one feature at a time):** F-08 and F-05 import, then F-02 and F-03 certificates and verification, then F-07, F-09, F-10, F-04 admin, F-11 withdrawal, F-12 search. F-06 learner portal last, behind a fake auth provider, and not wired to a real login.

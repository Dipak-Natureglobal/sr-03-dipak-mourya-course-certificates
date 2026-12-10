# Scope Lock — SR-03 Course progress and certificates (DRAFT v2)

Status: **READY FOR OWNER SIGNATURE — HG-1 NOT SIGNED.** Owner decisions approved by delegation (DEC-014); only the signature remains. Gate Owner: Dipak-Mourya. Tier: full, Track A.
Sources: `SR-03-Dipak-Mourya/BRIEF-SOW.md`, portal requirements message, client answers Q1 to Q10 and F-3 (DEC-008 to DEC-012). Fictional data only.
Supersedes draft v1 (CLI scope).

## In scope
| F-ID | Feature | Rule source |
|---|---|---|
| F-01 | Progress % per learner per course, recomputed from mandatory modules of the enrolled version. Export `pct_complete` ignored. | DEC-008 |
| F-02 | Certificate issued automatically on completion: all mandatory modules done AND final assessment score >= 0.70. None for withdrawn learners or when the score is missing. | DEC-006, DEC-008 |
| F-03 | Public certificate verification by certificate ID, no login. Shows name, course, issue date only. Revoked or replaced certificates do not verify. | DEC-008 |
| F-04 | Certificate correction, admin-only. A name correction reissues with the SAME certificate ID, logged; old PDF stops being valid. | DEC-008 |
| F-05 | Input validation and reconciliation of the CSV (bad scores, M9, version conflicts, dates). | DEC-004, DEC-007 |
| F-06 | Learner portal: sign in, see own course details, View Certificate when completed and passed. Authentication behind a replaceable interface. | DEC-010 to DEC-012 |
| F-07 | Admin login (email and password) at `/admin`, same listing view. | DEC-012 |
| F-08 | CSV import: upsert on learner + course + module, latest `completed_at` wins, previous valid values kept, summary of added, updated, skipped, failed. Import cannot reactivate a withdrawn learner. | DEC-005, DEC-007 |
| F-09 | Admin edit dialog: name, score, percentage, status. Every edit audit-logged. | Req 2 |
| F-10 | Audit log page (admin only). Append-only. | DEC-007 |
| F-11 | Learner withdrawal: permanent, confirmation modal, only admin can change a withdrawn status. A withdrawn learner holds no certificate. | Req 3, DEC-008 |
| F-12 | Admin search, server-side pagination, load-more scrolling working together. | Req 4 |

## Decided rules (evidence: starter files and client answers)
- Pass mark 0.70 (DEC-008). Course PM-101 only; courses are data so more can be added later.
- Enrolled version = learner's earliest row (DEC-008). Row key = learner + course + module (DEC-005).
- Timestamps stored UTC, shown in the learner's timezone (DEC-004).
- Public view: name, course, issue date. Admin view: Name, Learner ID, Timezone, Enrolled Version, Module Completion, Completion Date, Score, Percentage, Status, Course, Certificate ID.
- Stack: Next.js, Fastify, TypeScript, PostgreSQL, Zod, Vitest, Playwright (DEC-012).
- Learner emails (if the OTP fallback is used) are for sign-in only (DEC-011).

## Data findings (checked this session, assuming M3, M5, M7 are the final assessments)
- CSV: 1,428 rows, 390 learners. Rough eligibility under DEC-008, counting a module row as a completion: **about 199 eligible**, 10 complete but withdrawn, 34 complete with score below 0.70, 147 incomplete or no assessment score. Indicative only, not a test result.
- M9: 8 rows, learners L-081, L-085, L-131, L-153, L-190, L-283, L-364, L-378. Excluded.
- 64 duplicate keys: all progress snapshots, no decreases once dates are parsed correctly.
- 40 `completed_at` values in non-ISO formats (12 day-first slash, 28 without a zone).
- 21 learners with conflicting versions: resolved by earliest row.

## Out of scope
UI polish beyond what the requirements list, real email or SMS beyond sign-in, multiple courses in data (design allows it), real client data.

## Open items (do not block HG-1 unless marked)
| Item | Status |
|---|---|
| Final assessment module per version (M3, M5, M7) | Default D1 (data flag). Client confirm requested. Reason: scores appear only there; a flag makes a wrong guess a data fix. |
| Refund revokes certificate automatically vs by admin (Q4b vs Q7) | Default D2: automatic, logged, admin-reversible. Reason: client said a withdrawn learner never holds a certificate. Client confirm requested. |
| Does the PDF certificate print the score? | Default D3: certificate shows it (DEC-006), public verification does not. Reason: client's no-scores rule was about the verification link. Client confirm requested. |
| Hosting provider, deployment ownership, domain | Unconfirmed, Brightpath IT (DEC-012). |
| Learner sign-in method and email-to-Learner ID mapping | Unconfirmed, Brightpath IT (DEC-011, DEC-012). Blocks F-06 only. |
| Learners stamped "3" with no earlier row | Internal check pending. |
| Replies owed to client: what adding a course involves; what `pct_complete` shows; import columns | Pending. |

## Constraints (from SOW)
Claude Haiku 5.5 (default) or Sonnet 5.5 only. Plan and tests before code. Prompts and outputs in `delivery/PROMPT-LOG.md`. No real data.

## Sign-off
Gate Owner: Dipak-Mourya   Signature: Dipak Mourya  Date: 10-12-2026   (teach-back required). Not signed = no build. The AI does not sign this.

## Reasons for key choices (full list in DEC-013)
- Pure `packages/domain`: lets every business rule be tested without a database or server.
- Integer score 0 to 100 and `>= 70`: avoids decimal rounding at the 0.70 boundary.
- Random certificate ID and database-checked verification: stops enumeration and makes old PDFs invalid on correction.
- Auth and hosting behind interfaces: Brightpath IT has not confirmed either.

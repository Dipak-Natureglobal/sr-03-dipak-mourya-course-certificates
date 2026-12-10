# Client questions

## STATUS BOARD (2026-12-10)
| Group | State | Evidence |
|---|---|---|
| Q1 to Q10 | **DONE: asked and answered by the client** | Replies recorded in DEC-008 |
| F-3, F-3b, F-3c (learner sign-in) | **DONE: asked and answered** (approach agreed, IT confirmation pending) | DEC-010, DEC-011 |
| B1 to B10 | **OWNER DECISION DONE** (accepted as working positions, DEC-018). **CLIENT CONFIRMATION: NOT YET SENT.** The earlier send timed out. | DEC-018 ASSUMPTION table |
| Brightpath IT items | **UNRESOLVED**, nothing assumed | DEC-012, DEC-018 |

No question is left for the owner. Nothing here blocks the work that does not depend on a client answer. B1 to B10 stay marked "confirmation pending" until the client replies.

Status: Q1 to Q10 and F-3, F-3b, F-3c asked and answered (2026-12-10). **One reply to the client is still to send** (end of file): confirm D1, D2, D3 and answer their three explanation requests. Owner questions F-1, F-2, F-4 are decided as defaults (DEC-013, DEC-014). Recorded in DEC-008 and DEC-009.

## Answered

| # | Question (short) | Answer from client | Recorded as |
|---|---|---|---|
| Q1 | Final assessment = last mandatory module? Pass mark? Passing required for certificate? | Pass mark is **70% (0.70)**, not 40%. Complete = all mandatory modules + assessment at or above 0.70. Passing is required for a certificate. Final assessment is set out in `course.json` (not confirmed: see F-2). | DEC-008 |
| Q2 | 21 learners with two enrolled versions: which is correct? | **Earliest row** is the real version. Later "3" is a stamp error from the version 3 release (16 Nov 2026, midnight IST). | DEC-008 |
| Q3 | Module M9 (8 rows): what is it, count toward progress? | Not a recognised module. **Does not count** (preference). Set aside and report affected learners. | DEC-008 |
| Q4 | Confirm (a) withdrawn = no certificate, (b) existing certificates valid unless revoked, (c) admin-only correction by revoke and reissue. | (a) **Yes.** (b) Preference, not a rule. (c) Name correction **reissues with the same certificate ID**, is logged, old PDF stops being valid. Admin-only is a preference. | DEC-008. Conflict with Q7: see F-1 |
| Q5 | Should learners verify with a second detail? | **No lookup by Learner ID.** Employers verify by certificate ID link. Learners see own scores after normal login. | DEC-008. Login method: see F-3 |
| Q6 | Is PM-101 the only course? Build for more later? | **PM-101 only** for now. Build so courses can be added without rebuild. Client asked us to explain what adding a course involves: see F-6. | DEC-008 |
| Q7 | Refund after certificate: stays valid, or revoked? Can learners withdraw after completing? | Withdrawn learner never holds a certificate, so **revoke** (preference), deliberately and logged. Refund after completion is possible. Withdrawn learners leave completion numbers. | DEC-009 F-1 (conflicts with Q4(b)) |
| Q8 | Public verification page? What shows? | **Yes.** Link by certificate ID. Shows name, course, issue date only. No email, no scores. Revoked or replaced certificates do not verify. | DEC-008 |
| Q9 | Ignore export `pct_complete` and recompute? | **Yes.** Recalculate from mandatory modules. Optional modules never count. Client asked us to tell them what `pct_complete` shows: see F-7. | DEC-008 |
| Q10 | Admin and public view fields? | **Public:** name, course, issue date only. **Admin:** proposed fields plus course and certificate ID. Status includes Withdrawn. Completion date in learner's local timezone. | DEC-008 |

## Asked after answers (2026-12-10)

| # | Question | Client answer | Recorded as |
|---|---|---|---|
| F-3 | How should learners sign in to view their own scores? Options: email and password, one-time email code, or existing platform login. Emails needed? | **Our call, explain options in plain terms.** Preference (not a rule): reuse the login learners already have on the platform. If we use that, no emails are needed. If another option needs emails, say why and the client will check what can be shared. | Pending owner decision (O2). Plain-terms explanation owed to client. |
| F-3b | Does the platform offer single sign-on or an API for login checks? Who at Brightpath can give developers the details? Is a one-time email code acceptable as a fallback (needs learner emails)? | **Unknown.** Client does not know whether the platform offers single sign-on or an API; needs to ask IT or the platform team and will connect developers once told what is needed. One-time email code is an acceptable fallback (preference, not a rule). Emails would be shared only after the client confirms what can be shared, and only what sign-in needs. | Pending. Owner must send the client a list of technical questions for their IT team. See DEC-009 F-3. |
| F-3c | Proposal: host the portal under the Brightpath domain and use the existing Brightpath login, no separate account. If the platform cannot support it, approve one-time email code (OTP) using each learner's registered email mapped to Learner ID? | **Yes** to hosting under their domain and using existing login, **as long as IT confirms** the platform supports it. If not, **approves OTP fallback** (preference, not a rule). Needs to confirm with IT how the email-to-Learner ID mapping is shared. **Emails used only for sign-in.** **Public certificate verification stays open with no login.** | DEC-011 and DEC-012. IT confirmation still pending. |

## Owner follow-ups (decided as defaults in DEC-013; client confirmation where marked)

| # | Draft question | Why | Owner recommendation |
|---|---|---|---|
| F-1 | When a learner takes a refund after earning a certificate, should we automatically revoke it (logged), or keep it valid until an admin revokes it? | Q4(b) and Q7 conflict | Decided D2: auto-revoke on refund, logged. Client confirm in the reply below. |
| F-2 | Which module is the final assessment for each version: M3 (v1), M5 (v2), M7 (v3)? | `course.json` does not mark it. Inferred from where scores appear. | Confirm with the client |
| F-3 | Asked. Answered: see the table above. | Learner portal blocked without it | Resolved by client preference: platform login, if available (O2). |
| F-4 | Does the PDF certificate show the score, or only name, course and issue date? | DEC-006 says score is shown. Public verification shows no score. | Ask, and align DEC-006 with the answer |

## Learners to report back (Q3)
M9 affected learners, to send with F-series or as a reply: L-081, L-085, L-131, L-153, L-190, L-283, L-364, L-378.

## Internal (not for the client)
- F-5: check learners who enrolled on version 1 or 2 but whose rows are all stamped "3".
- Timezone and dates: DEC-004.
- Import validation and audit: DEC-007.
- Certificate content: DEC-006 (pending F-4).
- Key and duplicates: DEC-005.
- Stack and hosting: O1, DEC-003 superseded by the web-app scope.

## Awaiting Brightpath IT (via the client)
- Does the platform support secure login integration (single sign-on or API), and which standard?
- Hosting provider, who deploys and runs it, and domain configuration.
- Email-to-Learner ID mapping format, and how it is shared. Emails are for sign-in only.
- A test environment and test learner accounts.

## Reply drafted for the client (NOT sent): one message, three confirmations and three explanations
1. **Final assessment module.** `course.json` does not mark it. Scores appear only on M3 (version 1), M5 (version 2) and M7 (version 3), the last mandatory module of each. Is that the final assessment? (D1)
2. **Refunds.** When a learner is marked Withdrawn we plan to revoke their certificate automatically, logged. Only an admin could reverse it. Correct? (D2)
3. **Certificate content.** The learner's certificate would show name, course, issue date, certificate ID and assessment score. The public verification page would show only name, course and issue date. Is that right, or should the certificate omit the score too? (D3)
4. **Adding a course (you asked).** A new course needs its definition (versions, modules, which are mandatory, which is the final assessment), a course column in the import, and its pass mark. No code change.
5. **`pct_complete` (you asked).** It ranges 0 to 175, 37 rows are over 100, and for one learner and module it rises over time. We ignore it and calculate from mandatory modules.
6. **Import columns (you asked).** learner_id, learner_name, timezone, enrolled_version, module_id, completed_at, assessment_score, pct_complete, enrollment_status. No email or date of birth.
7. **Affected learners for M9:** L-081, L-085, L-131, L-153, L-190, L-283, L-364, L-378. Set aside and excluded.

## Added after running the rules on the real export (add to the next client message)
8. **M3 rows on later versions.** 14 rows are module M3 (a version 1 module) for learners whose earliest row says version 2 (13 learners) or version 3 (1 learner). Is the version on their earliest row wrong, or are these M3 rows an export error? Until you tell us we ignore the M3 rows and judge those learners on the version of their earliest row.

## B1 to B10: owner decision recorded, client confirmation pending (send as ONE message once the invigilator confirms the earlier timeout)
| # | Owner decision (working position) | Client confirmation |
|---|---|---|
| B1 | Final assessment is the last mandatory module: M3, M5, M7 | PENDING |
| B2 | Withdrawn revokes the certificate automatically, logged | PENDING |
| B3 | Certificate shows score; public verification does not | PENDING |
| B4 | Explain: adding a course needs a definition, a course column, a pass mark | PENDING (explanation) |
| B5 | Explain: `pct_complete` ignored, progress recomputed | PENDING (explanation) |
| B6 | Explain: import has no email or date of birth column | PENDING (explanation) |
| B7 | M9 learners excluded: L-081, L-085, L-131, L-153, L-190, L-283, L-364, L-378 | PENDING |
| B8 | 14 M3 rows on version 2 or 3 learners excluded | PENDING |
| B9 | Self-withdrawal means Withdrawn, same rules as B2 | PENDING |
| B10 | `dd/mm/yyyy` day-first; zone-less rows learner-local | PENDING |
Brightpath IT (via the client), kept separate and unresolved: SSO or API support and standard; test environment and accounts; email-to-Learner ID mapping; hosting, deployment ownership, domain.

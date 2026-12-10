# Requirements

| ID | Requirement | Source | Reason / decision | Acceptance test |
|---|---|---|---|---|
| R-1 | Progress % per learner per course from mandatory modules of the enrolled version; optional modules and export `pct_complete` ignored | SOW, client Q9 | DEC-008 | T-01, T-02 |
| R-2 | Enrolled version = learner's earliest row | Client Q2 | DEC-008 | T-03 |
| R-3 | Certificate issued automatically when all mandatory modules are done and final assessment >= 70; none if withdrawn or score missing | SOW, client Q1, Q4a | DEC-006, DEC-008, D1, D6 | T-04, T-05, T-06 |
| R-4 | Public verification by certificate ID, no login; shows name, course, issue date; revoked or replaced IDs do not verify | SOW, client Q8, Q10 | DEC-008, D3, D7, D8 | T-07, T-08 |
| R-5 | Admin-only certificate correction; name correction reissues with the same ID, logged, old PDF invalid | Client Q4c | DEC-008, D8 | T-09, T-10 |
| R-6 | CSV validated before write; invalid values flagged and previous valid values kept; M9 excluded | Client Q3, owner | DEC-004, DEC-007 | T-11, T-12, T-17 |
| R-7 | Learner portal: sign in, own record only, View Certificate only when completed and passed | Portal Req 1, client Q5 | DEC-011, DEC-012, D14 | T-13, T-14 |
| R-8 | Admin login at `/admin`; admin pages and APIs refuse anonymous and learner access | Portal Req 2 | D9 | T-15, T-16 |
| R-9 | Admin edit dialog: name, score, percentage, status, with audit and certificate effects | Portal Req 2 | D10 | T-19, T-20 |
| R-10 | Audit log page, admin only, append-only | Portal Req 2 | DEC-007 | T-21 |
| R-11 | Learner withdrawal: confirmation modal, permanent, only admin can change; revokes certificate | Portal Req 3, client Q4a, Q7 | D2, D11, D12 | T-22, T-23 |
| R-12 | Admin search, pagination and load-more working together | Portal Req 4 | D13 | T-24 |

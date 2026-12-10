# Decomposition

| # | Piece | Depends on | Test that proves it | Est. minutes |
|---|---|---|---|---|
| 1 | Domain rules (progress, eligibility, validation, dates) | none | T-01 to T-06, T-11, T-12 | 40 |
| 2 | Database schema and CSV import | 1 | T-17, T-18 | 40 |
| 3 | Certificates and public verification | 1, 2 | T-07 to T-10 | 40 |
| 4 | Admin auth, edit dialog, audit log | 2, 3 | T-15, T-16, T-19 to T-21 | 40 |
| 5 | Withdrawal | 3, 4 | T-22, T-23 | 20 |
| 6 | Admin search and paging | 4 | T-24 | 20 |
| 7 | Learner portal behind AuthProvider | 3 | T-13, T-14 | 25 |

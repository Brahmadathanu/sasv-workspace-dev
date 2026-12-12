# Podimarunnu — eight Tally Stock Item Register exports required (owner action)

Purpose: name the voucher(s) behind eight inward gaps. Voucher-wise Stock Item Register, **inward rows only**, one export per row below, saved beside the existing Stock Summary workbooks (`D:\tally-reports\`). No worker run, no automated extraction, no historical-company reload, no widening of the recovery population.

Tally company names are the three existing ledgers: `SASV 2024-2025` (1 Apr 2024 – 31 Mar 2025), `SASV 2025-2026` (1 Apr 2025 – 31 Mar 2026), `SASV 2026-2027` (1 Apr 2026 – 10 Dec 2026, the last complete extract day).

| # | Tally company | Exact item name | Period | Stock Summary row | Tally inward − canonical inward (discrepancy) | Tally closing / canonical closing | Suggested file |
|---|---|---|---|---:|---:|---|---|
| 1 | SASV 2024-2025 | RM - Artiban Podimarunnu | 2024-04-01 to 2025-03-31 | 2984 | 217.520 | 0 / −217.520 | register-2024-2025-artiban.xlsx |
| 2 | SASV 2024-2025 | RM - Balavardhini Capsule Podimarunnu | 2024-04-01 to 2025-03-31 | 3015 | 12.225 | 12.225 / 0.000 | register-2024-2025-balavardhini.xlsx |
| 3 | SASV 2024-2025 | RM - Pramehakalpam Podimarunnu | 2024-04-01 to 2025-03-31 | 3330 | 37.221 | 0 / −37.221 | register-2024-2025-pramehakalpam.xlsx |
| 4 | SASV 2025-2026 | RM - Thriphala Choornam Tablet Podimarunnu | 2025-04-01 to 2026-03-31 | 3521 | 140.000 | 17.5 / −122.500 | register-2025-2026-thriphala.xlsx |
| 5 | SASV 2026-2027 | RM - Artiban Podimarunnu | 2026-04-01 to 2026-12-10 | 3114 | 81.024 | 8.108 / −72.916 | register-2026-2027-artiban.xlsx |
| 6 | SASV 2026-2027 | RM - Jumbolene Podimarunnu | 2026-04-01 to 2026-12-10 | 3273 | 127.200 | 0 / −127.200 | register-2026-2027-jumbolene.xlsx |
| 7 | SASV 2026-2027 | RM - Regas Podimarunnu | 2026-04-01 to 2026-12-10 | 3498 | 100.350 | 0 / −100.350 | register-2026-2027-regas.xlsx |
| 8 | SASV 2026-2027 | RM - Thriphala Choornam Tablet Podimarunnu | 2026-04-01 to 2026-12-10 | 3587 | 140.000 | 40 / −100.000 | register-2026-2027-thriphala.xlsx |

Outward quantities already equal Tally in all eight rows; only inward is short. Suspected missing leg: `RM - Issue` production-output (IN) lines not stored by parser v1.1. Each export should show, per inward row: voucher date, voucher type, voucher number, quantity, godown. Canonical item ids: Artiban 1090 (#1, #5), Balavardhini 1074 (#2), Pramehakalpam 1100 (#3), Thriphala 1111 (#4, #8), Jumbolene 1134 (#6), Regas 1212 (#7).

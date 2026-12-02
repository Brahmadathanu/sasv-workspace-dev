# Sales authenticated acceptance — final retest (2026-12-02)

Verdict: **PASSED**. Mode `final`, fresh page load, no deliberate warming, initial requests kept, nothing discarded.
Run at 2026-12-02T14:09:35Z in the signed-in PWA by the owner, with the app's own request builders.

- 21 request shapes, 63 requests: zero RPC errors, zero Territory reconciliation residuals (evidence present on every period).
- Every sample under its ceiling (2000 ms MTD, History, Data Health MTD and Summary; 5000 ms annual) and under the 8 s deadline.
- Connection baseline (trivial RPC `ei_capabilities`, measured after the shapes): 82/125/89/118/109 ms, rtt hint 50 ms.

## Maxima and first requests (ms)

| Shape | first | max | ceiling |
|---|---|---|---|
| Summary totals @latest (first request of the session) | 1010 | 1010 | 2000 |
| Summary totals @30Nov | 366 | 1172 | 2000 |
| Summary top products / regions (both anchors) | 208–307 | 307 | 2000 |
| Territory region MTD (both anchors) | 191/296 | 296 | 2000 |
| Territory product YTD (both anchors) | 720/537 | 720 | 5000 |
| Territory all rolling_12 (both anchors) | 683/379 | 683 | 5000 |
| Data Health MTD (both anchors) | 220/387 | 392 | 2000 |
| Data Health YTD (both anchors) | 2869/1758 | 2869 | 5000 |
| Data Health rolling_12 (both anchors) | 2001/1428 | 2159 | 5000 |
| History monthly (both anchors) | 230/253 | 270 | 2000 |
| History by product (both anchors) | 226/263 | 378 | 2000 |

## Findings on the two earlier exceptions

- **History monthly**: previously 2104/1878/1927 ms at 30 Nov; now 253/270/241 ms (about 7x faster). The fix is the weighted, hash-joined History over the month state with exact parity (migration 20261202134703).
- **Summary totals**: previously 2771/1182/758 ms. The first request of a fresh session was 1010 ms and later requests were 221–222 ms; at 30 Nov 366/346 then a single 1172 ms outlier. Database-side time for the same statements is 115–219 ms, and the trivial-RPC baseline is 82–125 ms. The first-request penalty is therefore connection and session overhead rather than query cost. It is not reproducible at the earlier size, and the sample stays inside the ceiling with no samples removed.
- Remaining headroom note: Data Health annual first requests (2.9 s YTD, 2.0 s rolling) are inside the 5 s ceiling but are the next candidates should data volume grow.

Rollback scripts (`07_history_rollback.sql`, `03_rollback.sql`, `04_remove.sql`) remain tested and available; none was needed.

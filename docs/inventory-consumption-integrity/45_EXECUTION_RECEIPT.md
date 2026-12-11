# Receipt 45 — Consolidated reconciliation after the Journal recovery and R45 (2026-12-11)

Read-only against production except one self-aborting rollback rehearsal (§6, nothing persisted). No extraction, no enqueue, no worker action, cron 77 untouched (inactive), R45 not reapplied, no C2 publication, planner cutover, merge, Approval D or opening-evidence write. Receipts 39–44 are untouched. Workbooks, row-level comparator output and raw XML stay local; this receipt carries only the counts and the few record-level differences needed to explain the remainder.

## 1. Stock comparator, rerun

Method: the same 4,223 item-period records (opening evidence ready), the same cutoffs (31-Mar-2025, 31-Mar-2026, 8-Dec-2026), the same three Tally Stock Summary workbooks and the original opening evidence; canonical side read live from `v_inv_movement_stock_posting` (base-UOM, window opening..cutoff, all extract days COMPLETE). The classifier was first run on the saved receipt-36 postings and reproduced the old baseline exactly (3,495 / 335 / 392 / 1), so the two columns below are like for like.

| | Parity | Held | Mismatch | Negative book | Total |
|---|---:|---:|---:|---:|---:|
| Previous baseline (receipt 36/37/38) | 3,495 | 335 | 392 | 1 | 4,223 |
| **Now** | **3,875** | **335** | **12** | **1** | **4,223** |
| FY2024-25 | 1,332 | 69 | 5 | 0 | 1,406 |
| FY2025-26 | 1,269 | 111 | 3 | 0 | 1,383 |
| FY2026-27 | 1,274 | 155 | 4 | 1 | 1,434 |

Movement of records: 380 mismatches became parity; none got worse; holds unchanged (335, no record moved in or out); the negative book is unchanged. Parity is 91.8 % (was 82.8 %). Fire Wood is exact in all three years: closing 204,724 / 13 / 65,280 Kg with inward and outward both equal to Tally.

## 2. What remains (13 records) — by cause

**A. Identity merge, not a stock discrepancy (2 records, SASV 2024-25 and 2025-26: "Dark Maroon / White - 0 Size HG Cap Shell Regas").** Canonical item 2694 is fed by two Tally names, this one and "Red / White - 0 Size HG Cap Shell Regas". Taking the Red/White lines out reproduces Tally exactly: FY24 inward 300,000 and outward 184,000; FY25 inward 107,200 and outward 175,200. The canonical excess (FY24 +147,800 in / +89,800 out; FY25 +2,000 in) is exactly the Red/White movement. Needs a mapping decision (split into two items or accept as one item); not forced.

**B. Stock-neutral production pairs, comparator artefact (2 records, "Uluva: Grade 2").** FY24: inward and outward both 22.400 below Tally, closing 100.9 equals Tally. FY25: both 21.000 below Tally, closing 0 equals Tally (blank). Same family as the Uluva pair noted in receipt 38; no stock effect.

**C. Tally-side negative book, no discrepancy (1 record, Anchanakkallu, FY26-27).** Tally closing −0.455 and canonical −0.455, inward and outward equal.

**D. Genuinely unresolved: Tally inward not reproduced (8 records, in-house "Podimarunnu" semi-finished materials).** Outward equals Tally in every case; canonical inward is short, so canonical closing is below Tally's (negative for seven of the eight).

| Year | Item | Inward short by | Canonical closing | Tally closing |
|---|---|---:|---:|---:|
| FY24-25 | Artiban | 217.520 | −217.520 | 0 |
| FY24-25 | Balavardhini Capsule | 12.225 | 0.000 | 12.225 |
| FY24-25 | Pramehakalpam | 37.221 | −37.221 | 0 |
| FY25-26 | Thriphala Choornam Tablet | 140.000 | −122.500 | 17.5 |
| FY26-27 | Artiban | 81.024 | −72.916 | 8.108 |
| FY26-27 | Jumbolene | 127.200 | −127.200 | 0 |
| FY26-27 | Regas | 100.350 | −100.350 | 0 |
| FY26-27 | Thriphala Choornam Tablet | 140.000 | −100.000 | 40 |

What the posted lines show: every one has `Wastage` vouchers whose OUT lines carry a destination godown, and the inward legs of those vouchers are only the recovery quantity. For Thriphala FY26-27 the gap equals the four wastage OUT quantities exactly (20 + 40 + 40 + 40 = 140), but for the other seven records it does not equal the wastage totals, so one rule that explains all eight is **not** established and none is invented. These records need voucher-level Tally evidence (see §8, request not made).

The 335 held records are unchanged and are driven by line-level reviews, not by quantity differences: INVOICE_RELATIONSHIP_REVIEW (1,548 lines), UOM_REVIEW (192), PURCHASE_RETURN_REVIEW (120), MISSING_ORIGINAL_ISSUE (75), CLASSIFICATION_REVIEW (9) within the three windows (all items, including items outside the stock domain). Attribution of each of the 335 records to a single cause was not recomputed; the line counts are the categorisation.

## 3. The five additional production-receipt lines

| Line id | Date | Voucher | Item | Kg |
|---|---|---|---|---:|
| 218587 | 2024-07-09 | RM - Issue 993 | RM - Regas Podimarunnu | 33.450 |
| 219294 | 2024-07-31 | RM - Issue 1324 | RM - Artiban Podimarunnu | 24.324 |
| 219696 | 2024-09-21 | RM - Issue 1961 | RM - Artiban Podimarunnu | 24.324 |
| 219698 | 2024-09-21 | RM - Issue 1962 | RM - Jumbolene Podimarunnu | 42.400 |
| 222601 | 2025-01-06 | RM - Issue 3152 | RM - Regas Podimarunnu | 33.450 |

Verified independently against `_tmp_r38_presig` (same recipe: md5 of the sorted line hashes of non-Journal lines): **34 of 34 dates reproduce their stored signature once these five hashes are excluded; with them included only 30 of 34 do** (the four dates with extra lines: 9 Jul, 31 Jul, 21 Sep 2024 and 6 Jan 2025; line counts rise by exactly 1, 1, 2, 1). So nothing that existed before the replay changed.

Legitimate stock effect: each is the output (IN, shape BOTH) leg of an RM - Issue voucher whose ingredient OUT lines were already stored on the same voucher; class `production_stub` (rule 2), posted as `PRODUCTION_RECEIPT`, consumption, replenishment and wastage signs 0, not in the stock equation. Net +157.948 Kg of book inward across Regas (66.900), Artiban (48.648) and Jumbolene (42.400). Tally corroboration is partial: only Artiban FY24 has a comparator row, and its inward gap to Tally falls from 266.168 to 217.520, i.e. by exactly the 48.648 added and never past Tally. Regas and Jumbolene for FY24 have no Tally Summary row in the 4,223 population, so for them the support is the voucher structure and the signature test only. They first appeared in the v1.2 replay (ingested 06:42–07:27 UTC on 11 Dec); I did not diff the parser versions, so why v1.1 did not store them is not established.

## 4. Cinnamon Leaf Oil (one withheld 0.100 Kg)

The held line is Journal No. 2 of 21-Mar-2026 (id 208566), 0.100 Kg (= 100 Gm), item 251, `NO_CONVERSION`, still UNCLASSIFIED, so it posts nothing. Canonical item 251 has default unit **L**; Tally records it in **Kg**.

Authoritative local evidence: Tally item master for all three years lists the base unit as Kg. (opening 1 Kg in 2024-25 and 2025-26, 2.9 Kg in 2026-27); the FY25-26 Stock Summary row shows inward 2, outward 0.1, closing 2.9 Kg and the FY26-27 opening is 2.9 Kg. The only two movement lines the system holds for the item (the 2 Kg godown-transfer receipt on 28-Apr-2025 and this 0.1 Kg outward) reproduce 1 + 2 − 0.1 = 2.9 exactly if Kg is taken 1:1. **So the evidence supports "the item is a Kg item", not a Kg↔L conversion; no density or conversion is needed or assumed.** The defect is the canonical default unit. Item 251 has no BOM, indent, purchase-request, MRP or procurement reference (only an alias and a class map), so changing its default unit would not touch planning. This is a master-data change: not made, owner decision needed.

## 5. R45 review

| Check | Result |
|---|---|
| Registry | `20261211095115_inv_journal_outward_evidenced_reconciliation` present, recorded statement sha256 `20e53737926a03266c22544e77d363f1189770c411edbbb44a84b3ba56c6fa9b` = LF sha256 of the prepared R45 file |
| Production readback | 2 rules (ids 247, 248), 1 policy `JOURNAL_LEDGER_STOCK_OUT_ONLY_ADJ`; 284 lines CLASSIFIED/adjustment_negative (FY24-25: 1 line, −190; FY25-26: 283 lines, −1,183.827); exactly 1 Journal line unresolved (Cinnamon); Journal demand signs non-zero: 0; duplicate Journal identities: 0; duplicate hashes: 0 |
| Repository | **added** `supabase/migrations/20261211095115_inv_journal_outward_evidenced_reconciliation.sql` (byte-identical LF copy of the applied statement); previously only the prepared file existed |
| Guard | pin added in `REVIEWED_SASV_STOCK_POSTING_PINS` (heads `docs/post-c1-closure-evidence`, `claude/inv-final-closure`); guard test count 8 → 9, passes |
| Rollback | **none existed**; added `prepared/R45_ROLLBACK.sql` and rehearsed it as a self-aborting transaction on production: 284 lines restored, 0 rules, 0 policy rows, resolver guard removed, then verified nothing persisted (2 rules, 1 policy, guard present, registry row present, 284 lines, cron 77 inactive, queue idle) |
| CI compatibility | local static smoke run with CI base/head: flags only the seven CRLF migrations (unchanged), the three receipt-30 migrations on the `claude/` head only (pinned to the documentation head, as before) and two external-reviewer migrations that came in with the remote documentation branch (not mine); CI on the pushed head to be read |

Review notes (nothing changed for them): (a) R45 has hard production preconditions (controller state, cron 77, 34 verified dates, idle queue), so it cannot be replayed on an empty database; it is a one-time production change protected by the registry pin, like its predecessors in being state-dependent. (b) It rewrites the text of `inv_movement_resolve_line` by inserting a guard before the final `return query`; any future migration that recreates that function from an older copy would silently drop the guard, so a later resolver change must start from the live definition. (c) The R45 rules are priority 74 with shape OUT_ONLY and exact narration, so they cannot overlap the R38 rules (shape BOTH/IN).

## 6. Evidence preserved

`public._tmp_r38_presig` still holds the 34 pre-replay signatures (RLS on, service_role only); after §3 the table has done its job for the 34 dates and can be dropped on your say-so, the JSON copy is in `prepared/R38_PRE_REPLAY_SIGNATURES.json`. The comparator output (`cur_*.json`, mismatch rows) is local-only in the session scratchpad.

## 7. Monitoring, milestones and decisions

Receipts by IST day (v1.1 until 10 Dec afternoon, v1.2 after): 5 Dec 68 ok; 6 Dec 980 ok / 3 failed (ReadTimeout, WriteError); 7 Dec 46 ok; 8 Dec 47 ok / 7 failed (ConnectTimeout probes, APIError); 9 Dec 46 ok / 1 failed (APIError); 10 Dec 55 ok / 4 failed / 10 unavailable (CompanyUnavailable on the older-year probes); 11 Dec (to now) 75 ok / 1 failed (ReadTimeout). The one FY2024-25 probe of the handover (receipt 1345) succeeded.

- **Seven-day general monitoring** (from 5 Dec 22:29 IST): not complete and not shortened; every day so far except 5 and 7 Dec has at least one failed or unavailable receipt. Whether an isolated retried failure invalidates a day is the owner's rule to state; I count none as clean until told.
- **Three-day v1.2 focused acceptance** (from the first v1.2 job, 10 Dec 15:04 UTC): not complete. 10 Dec has failed and unavailable receipts; 11 Dec has one ReadTimeout. On the strict reading no qualifying day exists yet and the earliest possible completion is three clean days after the last failure.
- **Formal milestones: 10 of 14**, open 07, 10, 13, 14. Nothing in this receipt closes one. 10 is much closer (91.8 % parity) but still has 335 reviews and the 12 + 1 above; 07 is down to one unresolved line plus the three perfume holds, the Cinnamon unit and the identity merge; 13 waits for monitoring; 14 is not authorised.
- Scoped rate qualification (2,640 / 2,638 / 2,631) and Fire Wood consumption were reported by ChatGPT and not re-read here.

## 8. Genuinely unresolved (owner / approval needed)

1. **Podimarunnu inward gaps (§2D, 8 records):** need voucher-level Tally evidence for the six items; a specific extraction or register request, **not made** — needs your separate approval.
2. **Dark Maroon / Red-White mapping (§2A):** split into two canonical items or accept.
3. **Cinnamon Leaf Oil default unit (§4):** change item 251 from L to Kg (evidence supports it); no conversion assumed.
4. **Monitoring day rule:** does an isolated failed/unavailable receipt void a day?
5. Carried over: voucher-level spray-receipt rule (1,262.17 Kg wastage over-report), the 29.3 Kg foil and 10,000-tablet questions, the three perfume and other Kg/L holds, append-only authorisation for the eight opening-evidence rows.

# Periodic reports: management design and refinement plan

> **Confidentiality note (26 December 2026):** every business figure and material name in this document and its mock-ups is **synthetic and illustrative**. It shows the design and is not a record of company data. Design decisions, timings and references are unchanged. The originals are held privately by the owner.

Issue #641, PR #682. **APPROVED by the owner on 25 December 2026, after ChatGPT's review.** This is the authoritative specification for implementation and replaces all earlier revisions. Preparation is authorised. Applying a migration, merging, publishing, releasing and closing the issue are not. No code, data, migration or release was changed during planning. The mock-ups and figures use synthetic data.

## 1. Summary

The reports are accurate in most areas, but they give everything the same weight and mix three different material questions in one table. The plan has five parts:

1. **Open every format with what needs attention**, then the position by area, then the detail.
2. **Rebuild Materials around one question: do approved indents cover the shortage?** On 25 December, 148 raw and packing materials were short for batches in the queue. Approved indents fully covered 101, partly covered 15, and 32 had none. A further 24 could not be assessed.
3. **Shorten the infographic by about a third** (1080 × 3072 to 1080 × 2056 pixels for the monthly report) with larger text.
4. **Correct the server first.** The report leaves out short materials, including Closure Cap, Type A, which affects the most batches (112). The cause is that scheduled refreshes run in the wrong order.
5. **Remove the exporter's identity** from every exported file.

The approved decisions are in section 13.

### Changes made after review

| Review point | Result |
|---|---|
| Terminology | Adopted. "Approved, awaiting receipt" and "purchase commitment" are gone. The coverage bar no longer uses green, because covered shortages are still shortages |
| Uncovered quantity | Adopted after checking it against live data. Now the main quantity on the infographic. One limit is stated in section 6.3 |
| Materials stock value | ₹3.12 crore restored to the infographic as one line |
| P4 and P5 together | Adopted. The refresh is redesigned around completed stock loads. The three-day wait is dropped |
| One source of truth | Adopted. One server population feeds all readers, and one rank serves every list |
| Tie-breaker | Quantity removed. Batches already in process now break ties |
| Evidence states | Four states drawn (section 5.4). A new finding: 24 materials have no usable stock record, for three known causes (section 2.5) |
| Monthly planner | Lifecycle examined. Separate issue #688 opened (section 9) |
| Exporter identity | Removed from all exports (section 8) |

## 2. What is wrong with the material figures today

### 2.1 One row answers three different questions

| Figure in the current table | What it really covers |
|---|---|
| Batches, Deficit, Competing | Batches in the production queue now, including batches created in earlier months |
| Gross requirement, Still to procure | The whole December 2026 plan, after today's stock and all open indents |
| On open indents | Every approved indent not yet received, of any age and for any planning period |

Each figure is correct in its own scope. Side by side they look like one calculation, and they are not.

### 2.2 "0 still to procure" does not mean the shortage is dealt with

"On open indents" equals the Vendor-wise Buying List's **Qty to Buy** for every queue material compared. "0 still to procure" means only that the December plan needs no further indent. **18 materials show it although their indents do not cover the queue shortage.** Base Oil A, for example, is short by 7,360 Kg against 6,940 Kg of outstanding indents.

### 2.3 Short materials are missing

The report keeps a material only when two stored copies of its stock agree. On 25 December they differed for 12 materials, 5 of them short. Those 5 were dropped without a message:

- **Packing:** Closure Cap, Type A (112 batches) and Closure Cap, Type G (49).
- **Raw:** Preservative E (66), Sample Material J (30) and Sample Material K (4).

### 2.4 Why the copies differ

Each refresh reads the result of another, but the schedule runs them almost in reverse:

| Time (IST) | Refresh | Reads |
|---|---|---|
| 07:30 and 07:35 | Blockers and execution gates | Views built on reservations |
| 07:50 | Material status | Reservations |
| 07:55 and 08:00 | RM, then PM reservations | Current stock; RM also reads the priority queue |
| 08:15 | Priority queue | Batches |
| 10:25 | Report readiness | Current stock and batches directly, not the stored copies |
| 11:40 | Queue snapshot | Priority queue, reservations and status |

A similar sequence starts at 03:30, with the queue snapshot even earlier in the order (03:40). The schedule was the same on all four days examined (22 to 25 December).

Stock is loaded about three times each morning. On 25 December the second load finished at 07:48 (packing) and 07:53 (raw). The status copy was built at 07:50 from reservations made in the earlier run. The reservations were then rebuilt from the new stock. The two copies therefore disagreed for every material whose stock had moved.

The last load of the day finishes after the whole sequence: 09:28 and 09:40 on 25 December, 09:15 and 09:18 on 24 December, and 10:40 and 10:46 on 23 December. If that load changes any stock, the assessment is out of date until the next run.

**The current stock record is the authority.** On 25 December the reservations matched it for every material with a stock record. The status copy was the outdated one.

### 2.5 Materials with no usable stock record

**24 required materials (22 raw, 2 packing) have no usable stock record**, so a shortage can be neither confirmed nor ruled out. The raw materials appear in 31 batches and the packing materials in 5.

| Cause found on 25 December | Materials | What requires correction |
|---|---|---|
| Not linked to any Tally stock item | 18 (17 raw, 1 packing), mostly processed materials | Link the material to its Tally item, or confirm how its stock is meant to be recorded |
| Linked, but the item is absent from the stock loads of the last 120 days | 4 (3 raw, 1 packing) | Check the Tally item name, and whether the item is still used |
| Recorded stock is negative | 2 raw: Sample Material L and Sample Material M, each −0.50 Kg | Correct the stock entry in Tally |

These are not shortages and are never counted as shortages. Section 6.6 says how they are shown.

### 2.6 The ranking favours the wrong materials

Materials are ranked first by batches whose own need exceeds the entire stock. A bottle short for many batches can rank far below a jar affecting very few. The client text also says stock is allocated "in queue order". In fact raw materials are allocated by batch creation time, and packing materials by queue lane and then creation time.

### 2.7 Outstanding indent value is not shown

Approved indents not recorded as received are worth at least **₹2.64 crore**: raw ₹2.22 crore, packing ₹33.5 lakh, indirect ₹8.5 lakh. It is a minimum because 140 of 760 lines have no value yet. About ₹0.96 crore was approved more than 180 days ago. Purchase-order data was last loaded on 4 November 2025, so the report cannot say what has been ordered.

## 3. What is wrong with the presentation

| Area | Finding |
|---|---|
| All formats | No statement of what matters. A fall in sales, sales without a territory and old payables are plain rows |
| Screen | Materials fills a full screen (1,013 to 1,119 px), uses terms such as "book-stock deficit lines", and repeats its date three times |
| Infographic | 1080 × 2876 to 3072 px. Materials takes about half. Very small indirect items get their own table. A long grey paragraph closes the image |
| PDF | 9 to 10 pages. The plan table repeats its tiles. In the test report the batch annexure runs to 8 pages and repeats the same reason on every row |
| Exports | The footer prints the exporter's email address on every page and image |

## 4. Information hierarchy

A reader can stop at any level and still have a true picture.

| Level | Question | Screen | Infographic | PDF |
|---|---|---|---|---|
| 1 | What needs attention? | Headline band | Large figure in each card | Page 1 |
| 2 | What is the position? | Five area cards | Card rows and bars | One page per area |
| 3 | Which items? | Details dialogs | Top 3 or 5 shortages | Top 5 to 8 per area |
| 4 | Full schedule and records | Details, Records to complete | Not included | Annexures |

The headline subjects are fixed: sales, production, materials, finished goods, balances. The system does not decide what is "serious", because no thresholds have been approved. A subject with no data says so.

## 5. Designs

### 5.1 Screen

![Proposed screen for the monthly report](design-641-mockups/screen.png)

- The report fits in about 790 px at a width of 1240 px.
- Table links open the full lists: the 47 not fully covered, or all 148.
- **Tablet:** headline band in two rows, area cards two across, Materials columns stacked. **Phone:** one column. Each shortage shows its name above "112 batches · 1,44,000 Nos not covered".

### 5.2 Infographic

![Proposed monthly infographic](design-641-mockups/ig-monthly.png)

![Proposed daily infographic](design-641-mockups/ig-daily.png)

- Monthly 1080 × 2056 px, daily 1080 × 1820 px.
- Report text is 13 px or larger on the 540 px canvas. Only the footer is 12.5 px.
- Materials stock value (₹3.12 crore) is one line. There are no stock tables by class.
- The daily image shows how missing production data reads.

### 5.3 PDF

![Proposed PDF page 1](design-641-mockups/pdf-1.png)

![Proposed PDF materials page](design-641-mockups/pdf-mat.png)

| Page | Daily | Weekly | Monthly |
|---|---|---|---|
| 1 | Summary | Summary | Summary |
| 2 | Sales and production | Sales, with the seven days | Sales |
| 3 | Materials; finished goods and finance | Production and plan | Production and plan |
| 4 | – | Materials; finished goods and finance | Materials and procurement |
| 5 | – | – | Finished goods and finance |
| Annexures | About 3 pages | About 4 pages | About 4 pages |

- **Annexure A:** all shortages not fully covered by approved indents, and the materials not assessed.
- **Annexure B:** leading territories, products and SKUs, and sales source coverage.
- **Annexure C:** records to correct, grouped by cause and action, with batch numbers under each group.

### 5.4 When the evidence is incomplete

![Materials card in four evidence states; figures are illustrative](design-641-mockups/states.png)

- **A. Interim.** The heading names the stock date actually used and the first line says it is interim. A newer stock date must never head an older assessment.
- **B. No procurement access.** Same materials and batch counts, with no quantities, indents or values. The list covers all shortages, so its second and third rows differ from the other cards.
- **C. Coverage not assessed.** Those materials take their own patterned part of the bar.
- **D. No usable assessment.** The card says so and shows no shortage figures.

## 6. Materials and procurement presentation

### 6.1 Three questions, kept apart

| Question | Measure | Scope label |
|---|---|---|
| What is short now? | Batches, short by, in stock | "for batches in the queue" |
| Do approved indents cover it? | Fully, partly, without approved indents, not assessed | "Indent approval does not confirm ordering or receipt." |
| What further indents does the plan need? | Items and quantity | "whole month's plan, separate from the queue" |

### 6.2 Approved wording

| Use | Do not use |
|---|---|
| Fully covered by approved indents | Approved, awaiting receipt |
| Partly covered by approved indents | Part approved |
| Without approved indents | Nothing ordered |
| Coverage not assessed | Zero, or a blank |
| Outstanding approved indents | On order, in transit |
| Outstanding indent value | Purchase commitment |
| Shortages not fully covered by approved indents | Shortages not covered |

Short labels such as "101 fully" are allowed only directly under a heading or question that names approved indents. The PDF table of covered materials is headed "Fully covered by approved indents, still short".

### 6.3 Uncovered quantity

**Uncovered quantity = queue shortage − outstanding approved indents, never below zero.** It is the minimum recorded queue shortage not covered by outstanding approved indents. It is not a confirmed purchasing requirement, a supplier commitment or an assurance of supply. Live results:

| Material | Batches | Short by | Outstanding indents | Not covered |
|---|---|---|---|---|
| Closure Cap, Type A | 112 | 1,50,400 Nos | 6,400 | **1,44,000** |
| 450 mL Sample Bottle, Amber | 57 | 82,300 Nos | 55,800 | **26,500** |
| Base Oil A | 41 | 7,360 Kg | 6,940 | **420** |

The comparison is valid where the evidence is complete:

| Check on 25 December | Result |
|---|---|
| Shortage and indent units differ | 0 of 148 materials |
| More than one unit or stock figure within a material | 0 |
| Stock used differs from the current stock record | 0 |
| Issued material counted twice | No. The queue shortage uses remaining requirement |
| Raw material stock in receiving that would reduce a shortage | 0 |

**Its limit:** indents are not reserved for particular batches. An indent raised for another month still counts as cover, so the true gap can be larger. The planner, minimum order quantities and buying policy decide what to buy, and monthly requirements stay separate from this figure.

### 6.4 Rules

- **Short:** the material has unmet quantity in the current-month reservation snapshot.
- **Batches:** distinct batches with unmet quantity. Counts overlap between materials and are never added.
- **Fully covered:** outstanding indents are at least the shortage. **Partly:** above zero but below it. **Without:** zero. Compare unrounded figures.
- **Not assessed:** missing or negative stock, differing units, or records from different refresh runs. These never receive a coverage class.
- **Order:** batches short, then batches already in process that are short, then name, then item number. Quantities never affect the order.
- **Main list:** the same order, limited to shortages not fully covered.
- **Rounding:** one precision per row, so that the row adds up. Whole numbers for Nos and for rows containing 1,000 or more; one decimal otherwise.
- Old indents count as recorded, following the owner's decision of 25 December. Their age appears only beside the indent value.

### 6.5 Distinctions that must be preserved

| Distinction | Main view | Where it stays available |
|---|---|---|
| Recorded stock below the batch's own need, against stock claimed by other batches | One figure: batches short | Details and Annexure A, as two batch counts |
| Stock-record deficiency against physical shortage | "Short" always means by recorded stock | Definition in Details. No format claims a physical count |
| Current, interim, stale, unavailable | Heading date and first line | Details gives the times |
| Established against provisional monthly requirement | "Includes provisional requirements" when any exist | Marked per item in Details and the PDF |
| Indirect-material requirements and their qualifications | Stock value and indent value only | Details and the PDF materials page |
| Production stages, including mixed-stage batches | Grouped on the infographic | All stages on screen Details and the PDF |

### 6.6 Materials without a usable stock record

- Show them as a separate count, "Not assessed: no usable stock record", never inside the shortage count.
- List them in Records to complete, grouped by the causes in section 2.5. Each group says what is wrong, what to correct, and which materials and batches are affected.
- If the cause cannot be identified, say "No usable stock record; cause not identified". Do not guess.
- Never create a stock record, use zero in place of missing evidence, or leave these materials out.
- The corrections themselves are separate work and need their own authorisation.

### 6.7 What the infographic may contain

**Included:** total materials stock value, indent coverage and the leading uncovered quantities. Coverage and uncovered quantities appear only when the exporter has procurement access; otherwise use version B in section 5.4.

**Excluded:** detailed indent schedules, vendor information and outstanding indent value.

## 7. What stays, moves or goes

| Information | Screen | Infographic | PDF |
|---|---|---|---|
| Sales against previous period and last year | Keep, as bars | Keep | Page 1 and Sales |
| Sales without a territory | Keep, highlighted | Keep | Page 1; reasons in Sales |
| Leading territory and product | One row each | Omit | Sales |
| Units billed, customers | Details | Daily customers only | Sales |
| Sales source coverage | Details | Omit | Annexure B |
| Plan commenced, with receipt | Headline | Commenced only | Page 1 and Production |
| Batches by stage | Bar | Bar | Page 1 and Production |
| Packed and transferred | Keep with change | Transferred only | Production |
| Bulk received | Details | Omit | Production |
| Finished goods cover | Three rows | Three rows | Bars |
| Critical SKU | One | Omit | Top five |
| Traded stock | Details | Omit | Finished goods |
| Materials stock value | Total and by class | **Total only** | Page 1 total; classes in Materials |
| Uncovered quantity | Keep | **Keep** | Keep, with full breakdown |
| Materials by category: in stock, out, negative | Details | Omit | Annexure A |
| Deficit and competing batches | Details | Omit | Annexure A |
| Gross monthly requirement | Details | Omit | Omit |
| Requirement exceptions, missing recipes | Records to complete | Omit | Annexure C |
| Materials without a usable stock record | Count; list in Records to complete | Count | Count; list in Annexures A and C |
| Receivables and payables, over 90 days | Keep, as bars | Keep | Page 1 and Finance |

"Older than 90 days" is measured from the bill date. The reports must not call it "overdue".

## 8. Exporter identity

**Footer on every export: `Exported on 25 Dec 2026, 07:57 PM IST`.** The PDF keeps its page number on the right.

| Item | Finding | Action |
|---|---|---|
| PDF pages, infographic, manufacturing statement (PDF and CSV) | All print the account email through one function, `footerText` | Print the date and time only |
| Exporter object passed to the drawing code | Contains account id and email | Pass only the export time, so that identity cannot reach any embedded data |
| PDF properties | Organisation, title and time only | No change; add a test |
| File names, share title | Report type and date only | No change; add a test |
| Image source and screenshot fallback | Uses the same footer | Covered by the same change |

**There is no export audit log today.** The client records nothing when a report is exported, and I found no matching table or function in the database. The printed email was the only attribution. After this change nobody can tell who exported a file. **The owner has accepted this. Do not add a new attribution or audit mechanism.**

Keep the signed-in and permission checks that control whether export is allowed. Remove `resolveExporter` and `exporterFromUser` if nothing else uses them.

## 9. Monthly planner: separate workstream (issue #688)

**What the planner does.** For each month it takes the full month's requirement and subtracts "opening" stock. It then applies minimum order quantities and carries any excess into the next month. "Opening" stock is in fact today's stock. Issued quantities are not used. The approved Procurement Execution design describes planning over whole selected months, and a search of its design documents found no rule for replanning part-way through a month or for material already issued.

**What follows.** Before a month starts, this is sound. After production begins, issues reduce the stock but not the requirement, so the same need is counted twice. For Closure Cap, Type A, 20,000 of a planned 1,35,000 had already been issued.

**Indicative size.** Before minimum order rules, 54 materials need a further December indent. Using remaining instead of full requirement would make it 45. The database already holds planned, issued and remaining quantities for each material and month.

**Implications.** Mid-month indents may be too large or too early, which ties up working capital and storage. Part of the excess offsets the next month, so the effect may be mainly timing.

**Questions to settle before recommending a deduction:**

1. Is the full-month requirement intentional, for example because the plan is meant to be fixed at the start of the month?
2. Can every issue be matched to the month's plan, including issues for earlier batches, unassigned issues and over-issues?
3. How should later plan revisions, cancelled batches, receipts and the 12-month consumption comparison be treated?

Until then the reports show the planner's figure as recorded, labelled "whole month's plan". There is no adjustment in the reports.

## 10. Server corrections

Design and rehearse these together. Deploy them as two migrations: **P5 (refresh) first, then P4 (contract)**, because P4 relies on the run stamp that P5 creates. Each needs its own approval. None may use `db push`.

### 10.1 P5: one refresh in the right order

**Sequence**

1. Confirm the stock loads are complete.
2. Refresh the priority queue view.
3. Rebuild RM and PM reservations.
4. Rebuild RM and PM status from those reservations.
5. Rebuild the queue snapshot.
6. Run the readiness assessment on the same stock. It reads stock and batches directly, so it can otherwise describe a different moment from the shortage figures.
7. Publish the generation.
8. Rebuild blockers and execution gates. They serve other screens and are not report inputs; step 1 of the implementation must confirm this. If one of them proves to be a report input, it moves before step 7.

**Publication rule.** Reports may use a generation only after steps 1 to 6 have all succeeded. If any of them fails, the previous complete generation stays in use, marked interim. A partly finished generation is never shown as a current assessment.

**Design**

| Topic | Rule |
|---|---|
| Preferred method | Steps 2 to 7 run in one database transaction, so readers see the complete old set or the complete new set. Expected about 80 seconds |
| Fallback method | If readers would be blocked for too long, build stamped staging copies and switch them in one short step |
| Limits on staging | At most the published generation and one being built. Unfinished or replaced copies are removed. One published generation is the only authority. No second calculation path is kept |
| Start | The existing minute tick checks for change. A run starts when raw or packing stock **content** has changed since the last completed run and no raw or packing stock load is queued or running |
| Change during a run | Compare the stock content before publishing. If it changed, do not publish; run again |
| Delayed load | Wait at most 60 minutes for the other class, then run. Record each class's own stock date. When the late load arrives, run again |
| Failed load | Keep the last good stock and show its real date. Never treat a failed load as new stock |
| Repeated loads | Identical content does not start a run |
| Other changes | Two scheduled runs a day remain, using the same sequence, because batches and issues also change |
| Stamp | A run record holds a generation number, stock dates, load identities, content digest, start, finish and result. Every rebuilt set carries that number |
| Failure | Record it outside the failed work so that it is not lost on rollback. Retry at most three times, with increasing delay. Then wait for new content or the next scheduled run |
| Overlap | One lock. A second request is remembered and served once after the current run |
| Month change | The first run of a month builds the new month in full before it is published. Until then the previous assessment is shown with its own month and date |
| Manual path | `refresh_after_rm_allocation` uses the same lock and order. Today it rebuilds reservations before the queue and skips packing |
| Old schedule | The separate jobs are disabled, not deleted, and restored on rollback |

The database already has two working patterns to copy: the staged, revision-based procurement snapshot refresh, and the readiness refresh with its lock, content check and event history. The readiness refresh limits itself to one run in ten minutes; the new sequence must not be silently skipped by that limit.

**Workload.** The existing steps total about 1.5 to 2 minutes per run, twice a day. I expect two or three runs a day after the change. Five is a planning target for normal operation, **not a hard limit**: a genuine later change must always be processed. More than five in a day is recorded for review.

**No waiting period.** The reversed order is visible in four days of history and in the function definitions, so preparation can start on approval. Three days of observation follow deployment, as acceptance evidence.

### 10.2 P4: one material population

One private function, proposed as `periodic_private.material_shortage_population_v1`, returns one row for each queue material from a single generation. Everything else is a view of it:

| Output | Reader | Contents |
|---|---|---|
| `supply_position` in `material_quantities` | View right on the Procurement Execution Console | Full breakdown, indents, uncovered quantity and value |
| `material_priority_v1` in `material_shortages` | Every reader of the material section | Same materials, rank, batch counts and evidence state. No quantities, indents or values |
| Existing deficit and competing fields | Released client | Same names and types, calculated from the new population. Marked as compatibility fields |

- **One rank.** `impact_rank` is calculated once. The "not fully covered" list is the same order, filtered.
- **No second ranking to maintain.** The old ranking code is removed from the server in P4. The compatibility fields are removed in a later release, once no supported client reads them.
- **No silent exclusions.** Every queue material is short, not short, or not assessed with a reason.
- **One generation.** Reports read only the published generation. If its stored sets do not all carry its number, no coverage class is given and the state is `UNAVAILABLE`. If newer stock has loaded, the state is `INTERIM`.
- **Records to complete.** The materials without a usable stock record are supplied with their cause, under the existing permission for that dialog.
- `material_quantities` already reads the planner at 2.0 to 2.4 seconds per class. A new section would repeat that cost.

```json
"supply_position": {
  "contract": "MATERIAL_SUPPLY_POSITION_V1",
  "state": "CURRENT",
  "generation": {"id": 0, "assessed_at": "…", "queue_month": "2026-12-01",
    "rm_stock_as_of": "2026-12-25", "pm_stock_as_of": "2026-12-25",
    "newer_stock_loaded": false},
  "summary": {
    "RM": {"short": 96, "full": 70, "part": 6, "none": 20,
           "coverage_not_assessed": 0, "shortage_not_assessed": 22},
    "PM": {"short": 52, "full": 31, "part": 9, "none": 12,
           "coverage_not_assessed": 0, "shortage_not_assessed": 2}
  },
  "items": [{
    "kind": "PM", "stock_item_id": 0, "name": "Closure Cap, Type A", "uom": "Nos",
    "impact_rank": 1, "batches_short": 112, "batches_in_process_short": 30,
    "batches_own_need_exceeds_stock": 0, "batches_competing": 112,
    "short_qty": 150400, "stock_qty": 12500,
    "outstanding_indent_qty": 6400, "uncovered_qty": 144000,
    "coverage": "PART", "reason": null
  }],
  "not_assessed": [{"kind": "RM", "stock_item_id": 0, "name": "…",
    "batches": 0, "reason": "STOCK_ITEM_NOT_LINKED"}],
  "further_indent": {
    "planning_month": "2026-12-01", "counts": {"RM": 33, "PM": 21},
    "provisional": 0, "not_assessed": 0,
    "items": [{"kind": "PM", "stock_item_id": 0, "name": "Closure Cap, Type A",
      "uom": "Nos", "qty": 112600, "requirement_state": "ESTABLISHED"}]
  },
  "outstanding_indent_value": {
    "known_value_inr": 26400000, "lines": 760, "lines_without_value": 140,
    "older_than_180_days_inr": 9600000, "published_at": "…",
    "by_kind": {"RM": 22200000, "PM": 3350000, "IND": 850000}
  }
}
```

Identifiers, generation, `provisional`, `requirement_state` and the `further_indent` not-assessed count are placeholders.

| Field | Values |
|---|---|
| `state` | `CURRENT`, `INTERIM`, `UNAVAILABLE` |
| `coverage` | `FULL`, `PART`, `NONE`, `NOT_ASSESSED` |
| `reason` | `STOCK_ITEM_NOT_LINKED`, `STOCK_ITEM_NOT_IN_LOAD`, `NEGATIVE_STOCK`, `UNIT_MISMATCH`, `GENERATION_MISMATCH`, `ISSUE_REVIEW`, `NO_USABLE_STOCK` (cause not identified) |

| Part | Source | Rule |
|---|---|---|
| Shortage | `rm_` and `pm_reservation_snapshot_current_month` | Filter `month_start`; older months are kept in these tables. A null unmet quantity is not assessed, never zero |
| Receiving stock | `rm_status_snapshot_current_month` | Zero effect today. If a shortage is covered only by stock in receiving, report the count separately |
| Outstanding indents | `v_proc_indent_line_balance`, positive balances | Same as the Buying List |
| Further indents | `proc_pec_s5_unified_plan`, already read here | Established and provisional only; count the rest |
| Indent value | `v_proc_indent_line_buylist_base` | Missing values are counted, never treated as zero |

The counts 33 and 21 come from the planning view before the planner's review gates, so the final figures may be lower.

### 10.3 Deployment safeguards (as used for P1 to P3)

1. Capture the live definition, owner and permissions of every changed function, view and scheduled job. Pin each by hash. Stop if any differs.
2. Store the pre-images in `app_private.r3_rollback_defs`. Write a rollback script for each part and test it both ways.
3. Pin the migration and rollback files by SHA-256 with LF line endings.
4. Run acceptance and regression suites on PostgreSQL 16 and 17.
5. Extend the deployment verifier with pre and post phases for P5 and P4. A missing, extra or failed check must stop the deployment.
6. **Rehearse in production inside one transaction that is rolled back:** preflight, migration, ledger row and post-apply checks. Send nothing for commit until this passes. If a step cannot run inside a transaction, stop and report it.
7. Record the ledger row by the established method. No ledger repair.
8. Compare P5's rebuilt sets with direct SQL before asking for approval to apply P4.
9. Roll back in the reverse of the order actually applied (section 12). Leave unrelated migrations, data and ledger rows untouched.

## 11. Implementation sequence for Sonnet 5.6

Work on `claude/ind-ei-integration-641`. **Steps 0 to 7 prepare the server and client together in one pass and need no further design decision.** Production changes need separate owner approval at steps 7 and 9. Never stage the `supabase/migrations/*.sql` files that already show as modified. Keep the PR unmerged and the release unpublished. **The P1 operational ETL acceptance gate (26 December) stays independent:** do not change it or claim it here. Preparation does not wait for it. P5 must not be applied until its result is recorded, because P5 changes the schedule being observed.

| Step | Work | Files | Done when |
|---|---|---|---|
| 0 | Read this plan and the status document. Run the current client suite | – | 297 of 297 pass, or differences are explained |
| 1 | Settle the technical questions in section 13. Write P5 and P4 with guards, rollbacks and acceptance suites | Two migrations; `scripts/ind-canonical-641/` | Both pass on PostgreSQL 16 and 17 |
| 2 | Build the shared view model `managementView(doc)` on fixtures that follow the P4 contract | New `periodic-reporting-management.js`; `-evidence.js` | Unit tests cover every state in section 12 |
| 3 | Remove exporter identity | `-footer.js`, `-brief.js`, `-report.js`, `-statement.js`, `-view.js`, `-export.js`, `periodic-reporting.js` | Privacy tests pass on all exports |
| 4 | Rebuild the screen | `-brief.js` (`dashboardHtml`, `materialsScreen`), CSS | Matches the mock-up at 1280, 768 and 375 px |
| 5 | Rebuild the infographic | `-brief.js` (`briefingHtml`, `ig*`), CSS | Readable with the longest real names |
| 6 | Rebuild the PDF | `-report.js` | All three reports complete |
| 7 | Rehearse P5 and P4 in production, rolled back. **Stop for owner approval** | Rehearsal receipt | Every check passes for P5, then P4 on top of it |
| 8 | After approval, apply P5 and verify a full stock-load cycle | Deployment receipt | One generation across all sets; no material dropped |
| 9 | Repeat the P4 rehearsal. **Stop for owner approval**, then apply and reconcile | Deployment receipt | All queue materials match direct SQL |
| 10 | Verify the prepared client against live P4 data. Then remove superseded presentation paths | `-matrix.js`, `-evidence.js`, CSS | No unused exports; diagnostics unchanged |
| 11 | Change the cache token, regenerate integration pins, run all checks | Integration pin script | Local and hosted checks pass |
| 12 | Produce all nine outputs from live data | Receipt | Owner accepts |

- All three formats read the same view model. No format builds sentences from raw data.
- The client never calculates coverage, uncovered quantity, shortage or rank.
- If P4 data is absent, the client shows state D. It must not fall back to the old table. The client is therefore not published before P4 is in production.
- Keep existing sharing, permission, offline and diagnostics behaviour.
- Change a test only when this plan changes what it checks. List each one in the receipt. Known: eight client test files refer to the exporter; those that check the old footer text must change.

## 12. Acceptance criteria

**Figures**

1. The same measure has the same value on the screen, infographic and PDF, apart from rounding.
2. Full + part + none + coverage not assessed equals the short count, in total and by class.
3. **Every queue material** reconciles with direct SQL: state, batches, quantities, indents, uncovered quantity and rank. Zero differences.
4. A stock disagreement placed in test data keeps the material listed and removes its coverage class.
5. Both reader groups receive the same materials, batch counts and rank.
6. Sales, production, finished goods and finance figures do not change.

**Refresh**

7. After a changed load, all sets carry one generation number, and the assessment uses that stock.
8. These cases are tested: identical reload; only one class loaded; late load; failed load; stock changing during a run; failure at each step; retries used up; manual refresh during a run; readers during a run; month change.
9. A partly finished or failed generation is never visible to reports, and the previous complete one stays available with its real date.
10. A genuine source change is always processed, even after five runs in a day. An unchanged source starts no extra run.
11. Staging copies, if used, stay within the limits in section 10.1.

**Permissions and privacy**

12. A reader without procurement access receives no **procurement-restricted** quantity, indent information or procurement valuation anywhere in the server response or export, not only on the screen. This covers short, uncovered and outstanding indent quantities, further indents and indent value.
13. The same reader still receives everything their other permissions allow: production quantities, permitted stock information and values, finance and costing information, the corrected material list, batch counts and rank.
14. Inventory, finance and costing permissions are each tested separately and in combination. None changes.
15. No export contains an email address, name, username or account identifier in visible text, raw file bytes, properties, metadata, file name or embedded data. The footer matches the approved form, with time zone, and PDF pages are numbered.

**Records**

16. Materials without a usable stock record are counted apart from shortages and appear in Records to complete with their cause. The counts add up to every queue material.

**States:** no shortages; all covered; none covered; coverage not assessed; interim; unavailable; planner unavailable; provisional requirements; production activity unavailable (never zero); comparison missing or zero (no percentage); longest names; negative stock.

**Wording:** main views contain none of "deficit", "competing", "book-stock", "still to procure", "awaiting receipt", "commitment" or "on order".

**Performance**

| Measure | Now | Limit |
|---|---|---|
| `material_quantities` | 4.7 to 4.8 s | No more than 1 s added |
| Monthly document | 17.6 to 18.2 s | No more than 1 s added; the 30 s timeout is not raised |
| One refresh run | About 1.5 to 2 min in total | 2.5 min |
| Minute check when nothing changed | – | 50 ms target. Reliable change detection comes first |

**Size targets.** These are strong targets. Exceed one only to keep content readable or correct, and record why.

| Format | Target |
|---|---|
| Screen at 1280 px | Report about 900 px; Materials about 420 px |
| Infographic | Daily 1080 × 1900; weekly and monthly 1080 × 2150 |
| Text on the 540 px canvas | 13 px; footer 12.5 px |
| PDF main pages | Daily 3, weekly 4, monthly 5 |
| Phone at 375 px | No sideways scrolling (required) |

### Rollback

- **Client reference:** the reporting implementation at `b367883151fffbd80d4c9e935c3c088f4e92bc4e`. Restore only the files and changes that belong to this work, by reverting its own commits. **Do not reset the application to that token if later, unrelated work would be lost.** Afterwards, confirm that unrelated features still pass.
- **Server:** the reverse of the order applied. With both in place, roll back P4 first, then P5. Each restores its captured definitions, permissions and schedule.
- Never touch unrelated migrations, data or ledger rows. Remove only the ledger row of the part being rolled back, by the method used for P1 to P3.
- The released client must work before, between and after both migrations, and after either rollback.

## 13. Approved decisions and open technical questions

### Owner decisions, 25 December 2026

| No. | Decision | Status |
|---|---|---|
| 1 | Revised design and mock-ups | Approved |
| 2 | Preparation of P5 and P4 | Approved. Applying either in production needs separate authorisation |
| 3 | Rank by distinct batches affected, then by batches already in process | Approved |
| 4 | Indent coverage and leading uncovered quantities on the infographic, for exporters with procurement access | Approved |
| 5 | Outstanding indent value on screen and PDF only, by permission | Approved |
| 6 | No exporter identity in any circulated report, and no new audit mechanism | Approved |
| 7 | Separate high-priority issue for the monthly planner | Approved; opened as #688 |

Also accepted: total materials stock value stays on the infographic; no green for covered shortages; the qualification on uncovered quantity; the dependency-aware refresh; the visual direction, information hierarchy, size targets and performance limits. Do not start another design round for small differences in size.

No further owner design decision is needed unless a new conflict between business rules is found.

### Technical questions for Sonnet, to settle in step 1

1. **Can steps 2 to 7 of the refresh run in one transaction without blocking readers?** Check in particular whether the priority queue view can be refreshed concurrently inside it. If not, use the staging method.
2. **Are blockers and execution gates truly not report inputs?** Trace every reader. The answer decides whether they come before or after publication.
3. **How long will the manual allocation refresh take with packing included?** If it is noticeably slower for the user, queue the packing part without publishing a mixed generation.
4. **How should the readiness refresh's ten-minute limit and event history work inside the new sequence?**
5. **What identifies a completed and changed stock load reliably and cheaply?** Load job status, load identity and a content digest are all available.

## 14. How this was checked

- **Database, read-only:** refresh history for 22 to 25 December, function and view definitions, stock-load times, coverage and unit checks for every shortage, the cause for each unassessed materials, indent balances and the planner's definition.
- **Not proven:** that the final morning load changes stock on a typical day. On 25 December it did not leave any difference.
- **Client code:** every use of the exporter's identity, PDF properties and file names.
- **Live reports:** the daily and monthly screens and the monthly infographic were viewed for revision 1. The live PDFs were not regenerated; their page counts come from the refinement receipt.
- **Mock-ups** are drawings, not working code. Weekly, tablet and phone versions were not drawn.
- **Client test suite:** not run, because no code changed.

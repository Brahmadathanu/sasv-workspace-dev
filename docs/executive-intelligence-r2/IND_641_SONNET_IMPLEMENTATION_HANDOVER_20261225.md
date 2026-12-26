# Issue #641: implementation handover for Sonnet 5.6

Paste the text below into a new Sonnet 5.6 session.

---

You are implementing an approved design for SASV Periodic Reporting: issue #641, draft PR #682, repository `Brahmadathanu/sasv-workspace-dev`. Design is finished and approved. Do not redesign.

**Where to work**

- Worktree `D:\claude-sessions\sasv-wt-ind-641-int`, branch `claude/ind-ei-integration-641`. Fetch first and confirm that the branch head contains the approved plan.
- Supabase project `qhmoqtxpeasamtlxaoak`. Until a deployment is approved, use read-only SQL and rolled-back rehearsals only.

**Read first, in this order**

1. `docs/executive-intelligence-r2/IND_641_MANAGEMENT_DESIGN_PLAN_20261225.md`: the authoritative specification. If another document disagrees, this one wins.
2. `docs/executive-intelligence-r2/design-641-mockups/`: `screen.png`, `ig-monthly.png`, `ig-daily.png`, `pdf-1.png`, `pdf-mat.png`, `states.png`.
3. `docs/executive-intelligence-r2/IND_641_AUTHORITATIVE_WORKFLOW_STATUS.md`: current state.
4. `IND_641_R3_P3_FINAL_DEPLOYMENT_READINESS_RECEIPT_20261225.md` and `scripts/ind-canonical-641/r3-*`: the deployment method to copy.

**Your task: plan steps 0 to 7, server and client together, in one pass**

1. Settle the five technical questions in section 13 of the plan, with evidence.
2. Write P5 (one refresh in the right order, published as complete generations) and P4 (one material population, `MATERIAL_SUPPLY_POSITION_V1`), each with guards, rollback and acceptance suites.
3. Build the shared management view model and rebuild the screen, infographic and PDF from it, on fixtures that follow the P4 contract.
4. Remove exporter identity from every export. The footer is `Exported on 25 Dec 2026, 07:57 PM IST`; the PDF keeps page numbers. Add no audit mechanism.
5. Add the materials without a usable stock record to Records to complete, grouped by cause.
6. Rehearse P5, then P4 on top of it, against production inside one rolled-back transaction.
7. Write one receipt and stop. Ask the owner to approve applying P5.

Then follow steps 8 to 12. P5 and P4 each need their own owner approval.

**Rules that must hold**

- The server calculates shortage, coverage, uncovered quantity and rank. The client only displays them. No alternative procurement calculation, no indent expiry rule.
- Rank by distinct batches affected, then batches already in process, then name, then item number. Never by quantity.
- Reports use only a complete published generation. If a run fails, the previous one stays, marked interim.
- Five runs a day is a target, not a limit. A genuine change is always processed.
- "Covered by approved indents" never implies ordered, received or resolved. Uncovered quantity is a minimum recorded gap, not a purchase quantity.
- Readers without procurement access receive no procurement-restricted data anywhere in the response or export. They must still receive everything their other permissions allow.
- The infographic shows total materials stock value, coverage and leading uncovered quantities. It never shows indent schedules, vendors or indent value.
- Materials without a usable stock record are not shortages. Never treat missing stock as zero, and never leave them out.
- Always filter the reservation snapshots by `month_start`; older months are kept in the same tables.

**Safeguards, as for P1 to P3**

- Exact pre-image, migration and rollback pins (LF SHA-256), and pre-images stored in `app_private.r3_rollback_defs`.
- Acceptance and regression on PostgreSQL 16 and 17.
- Fail-closed pre and post verification.
- Full reconciliation of every queue material, not a sample.
- Permission tests on the raw server response.
- The released client must work before, between and after both migrations.
- Server rollback is the reverse of the order applied. Client rollback reverts only this work's commits; it must not remove unrelated later changes.

**Not authorised:** applying any migration, production data changes, `db push`, ledger repair, merge, publication, Electron or Tally agent release, or closing issue #641.

**Separate matters**

- The P1 ETL acceptance on 26 December is an independent gate. Do not claim it. Your preparation does not wait for it, but P5 must not be applied until its result is recorded, because P5 changes the schedule being observed.
- The monthly planner question is issue #688. Do not change the planner here.
- Correcting stock records or item links is separate authorised work.

**Working notes**

- Never stage `supabase/migrations/*.sql` files that show as modified and are not yours.
- The repository is public. Do not add personal data, credentials or new live financial figures to commits.
- Never type or ask for the owner's password. If a check needs a signed-in session, ask the owner to sign in.
- The owner is not a coding expert. Report in plain language.
- Ask the owner only if you find a new conflict between business rules, or when an approval above is needed.

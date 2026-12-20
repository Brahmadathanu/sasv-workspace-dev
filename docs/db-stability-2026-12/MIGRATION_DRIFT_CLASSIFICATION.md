# Migration drift classification (read-only; nothing replayed, no history rewritten)

Compared `supabase_migrations.schema_migrations` (930 rows) with `supabase/migrations/` (833 files before this work).

| Class | Count | Description | Action |
|---|---|---|---|
| A. Remote-only (applied, never committed) | 105 | All dated Sep–Dec 2026 (49 Sep, 26 Oct, 15 Nov, 15 Dec). Name prefixes: eaushadhi 27, wp07 9, mrp 8, add 7, fix 6, costing 5, harden 4, wp10 4, others. | Owner/team to export the SQL from the remote history into the repo as documentation under a separate PR. **Do not replay** (already live). |
| B. Repo-only (file exists, no matching remote name) | 8 | Includes the eaushadhi_* files, `fn_get_lab_uom_picker`, `ppm_s1_secure_pricing_policy_write_rpcs`, `rm_receiving_single_source_priority`. Their objects exist live (all 9 eaushadhi RPCs, `regulatory` objects, `lab.fn_get_lab_uom_picker`, snapshot extra columns, both PPM functions), so they were applied under other names/versions. | Treat as superseded/applied elsewhere. Function-body equality not yet verified — verify before relabelling. **Do not replay.** |
| C. Version-stamp mismatch | 34 of 825 shared names | Same name, different timestamp (benign MCP server-side stamping). | None; consistency is name-based. Align filenames only for new work. |

This programme's migrations were renamed to the server-stamped versions (`20261219092854`, `20261219092911`) so repo and remote agree.

Open item: obtain remote SQL for class A to close the gap properly.

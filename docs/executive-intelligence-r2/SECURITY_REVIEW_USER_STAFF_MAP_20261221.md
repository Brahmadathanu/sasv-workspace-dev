# Security-review item: `public.user_staff_map` is writable by every signed-in user (21 Dec 2026)

Status: **open, separate from the Periodic Reporting release.** Found during the read-only exporter-identity check for PR #659. Nothing was changed: no permission, policy, grant or data. Owner decision for this release: the export footer prints the verified e-mail; no display-name work follows from this item.

## Observed (read-only catalog queries, project `sasv-workspace`, 21 Dec 2026)
- Table `public.user_staff_map(user_id PK, staff_id UNIQUE → hr.staff(id) ON DELETE CASCADE, is_active, created_at, updated_at)`; 7 rows against 31 auth users. RLS enabled, not forced.
- Grants to `authenticated`: `INSERT, SELECT, UPDATE, DELETE`.
- Policy `user_staff_map_authenticated_crud` (PERMISSIVE, `authenticated`, `ALL`): `USING ((SELECT auth.uid()) IS NOT NULL)` and `WITH CHECK ((SELECT auth.uid()) IS NOT NULL)`. It checks only that the caller is signed in; it does not tie `user_id` to `auth.uid()` or require any role.
- Policy `external_reviewer_quarantine` (RESTRICTIVE, `ALL`): `NOT app_is_external_reviewer()`; trigger `external_reviewer_reject_dml` (statement-level, before insert/update/delete/truncate). These stop external reviewers only, not other signed-in users.
- View `lab.v_current_user_staff_context` (owner `postgres`, no `security_invoker`): `SELECT usm.user_id, usm.staff_id, hs.full_name, hs.designation FROM user_staff_map usm JOIN hr.staff hs ON hs.id = usm.staff_id`, no `auth.uid()` filter, `SELECT` granted to `authenticated`. Functions `public.fn_get_staff_id_for_user` and `lab.fn_get_staff_id_for_user` also read the table.

## Affected operations
- **Read:** any signed-in user can list every user-to-staff mapping, and through the view each mapped person's full name and designation.
- **Insert / update / delete:** any signed-in user can map any `auth.users` id to any unmapped staff row, re-point an existing mapping, or delete mappings (`ON DELETE CASCADE` only runs from `hr.staff`; deleting a map row removes that person's identity link).

## Potential impact
- Identity attribution that relies on the mapping (lab analysis default "Analysed by"/PIC selection, any function that resolves the current user's staff id) can be self-assigned or disrupted: a user could present as another staff member, or remove another person's link.
- The `UNIQUE (staff_id)` constraint lets one user block another's mapping by occupying the staff row.
- Disclosure of staff names and designations to all signed-in users via the view.
- No evidence in this review that it has been misused; the data was not changed or inspected beyond counts and structure. The Periodic Reporting export does **not** use this table (the footer uses the auth-verified e-mail only).

## Suggested review questions (not actioned)
Who needs to write this table, and through which role or RPC? Should the policy be split by command with `user_id = auth.uid()` for reads and an administrative role for writes? Should the view be `security_invoker` with the same filter? Which consumers depend on the current behaviour? Any change belongs in a reviewed migration with its own regression evidence.

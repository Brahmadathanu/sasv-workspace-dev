-- e-Aushadhi Product Details: let signed-in staff READ the disease and condition list, so it can be offered for picking.
-- The table has row level security with only a restrictive policy, so today every signed-in read returns no rows.
-- Read only: no insert, update or delete policy is added. The restrictive external_reviewer_quarantine policy still
-- applies, so external reviewers continue to see nothing.
drop policy if exists therapeutic_indication_staff_read on public.therapeutic_indication;
create policy therapeutic_indication_staff_read
  on public.therapeutic_indication
  for select
  to authenticated
  using ((select auth.uid()) is not null); -- the same rule as products_authenticated_read

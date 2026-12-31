-- The product list timed out for 200-row pages: the planner chose nested loops over the readiness view.
-- Plan setting only; no data, grants or definition change. Undo: ALTER FUNCTION ... RESET enable_nestloop.
alter function public.rpc_eaushadhi_product_inventory_v1(text,integer,text,text,text,text,text,text,integer,integer,integer)
  set enable_nestloop = off;

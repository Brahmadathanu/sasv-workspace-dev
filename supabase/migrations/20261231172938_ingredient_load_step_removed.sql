-- After the load: remove the one-time step.
drop function public.rpc_ingredient_load(jsonb, jsonb, boolean);
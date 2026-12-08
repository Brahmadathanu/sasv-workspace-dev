SET LOCAL lock_timeout='5s'; ALTER VIEW public.sales_monthly SET (security_barrier=true, security_invoker=false);

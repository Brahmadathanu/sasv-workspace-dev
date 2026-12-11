select md5(jsonb_agg(to_jsonb(h) order by id)::text) from public.batch_plan_headers h;
select md5(jsonb_agg(to_jsonb(b) order by id)::text) from public.batch_plan_batches b;
select md5(jsonb_agg(to_jsonb(l) order by id)::text) from public.batch_plan_lines l;
select md5(jsonb_agg(to_jsonb(d) order by id)::text) from public.bmr_details d;
select md5(jsonb_agg(to_jsonb(w) order by id)::text) from public.daily_work_log w;
select md5(jsonb_agg(to_jsonb(c) order by id)::text) from public.bmr_administrative_corrections c;

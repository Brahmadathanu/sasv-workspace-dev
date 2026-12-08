set local lock_timeout='3s';
create or replace view app_private.inv_consumption_month_preview as
select p.*
from app_private.inv_month_projection p
cross join app_private.inv_month_projection_control c
where not c.rebuild_all
  and c.calendar_month=date_trunc('month',now() at time zone 'Asia/Kolkata')::date
  and not exists(select 1 from app_private.inv_month_projection_dirty d where d.month_start=p.month_start);

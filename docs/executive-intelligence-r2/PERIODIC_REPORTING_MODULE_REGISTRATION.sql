-- Periodic Management Reporting: OWNER-RUN module registration (launcher tile for PWA + Electron).
-- NOT applied to production by the client PR and deliberately NOT placed in supabase/migrations
-- (the protected-path guard rejects new migrations from client work). Data-only and idempotent.
-- Grants nothing: tile visibility needs an explicit module:periodic-reporting assignment, and every
-- report action is still gated server-side by ei_capabilities / the six ei_periodic_* RPCs.
INSERT INTO public.permission_targets(key,kind,label,sort_order,is_assignable,meta)
VALUES ('module:periodic-reporting','module','Periodic Management Reporting',1000,true,'{}'::jsonb)
ON CONFLICT (key) DO UPDATE SET label=EXCLUDED.label,is_assignable=true;

INSERT INTO public.app_modules
(module_key,target_key,label,description,section_key,sort_order,icon_key,is_active,is_assignable,show_in_navigation,min_nav_mode)
VALUES ('periodic-reporting','module:periodic-reporting','Periodic Management Reporting',
 'Daily, weekly and monthly management reports and the monthly consolidated WIP statement: preview, frozen versions, publication and export.',
 'admin',15,NULL,true,true,true,'read')
ON CONFLICT(module_key) DO UPDATE SET
 target_key=EXCLUDED.target_key,label=EXCLUDED.label,description=EXCLUDED.description,
 section_key=EXCLUDED.section_key,sort_order=EXCLUDED.sort_order,min_nav_mode='read',
 is_active=true,is_assignable=true,show_in_navigation=true,updated_at=now();

INSERT INTO public.app_module_clients(module_key,client_key,route_path,nav_enabled,launch_mode)
VALUES ('periodic-reporting','pwa','public/shared/periodic-reporting.html',true,'direct'),
       ('periodic-reporting','electron','public/shared/periodic-reporting.html',true,'direct')
ON CONFLICT(module_key,client_key) DO UPDATE SET
 route_path=EXCLUDED.route_path,nav_enabled=true,launch_mode='direct',updated_at=now();

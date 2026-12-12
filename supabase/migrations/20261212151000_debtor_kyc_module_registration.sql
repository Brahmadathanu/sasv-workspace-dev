-- Debtor KYC: register the standalone module in the application catalogue (launcher tile for Electron and PWA).
-- NEW DDL (not yet in production): production holds permission target module:debtor-kyc but no app_modules / app_module_clients row.
-- Data-only and idempotent. Grants nothing: visibility of the tile still requires an explicit module:debtor-kyc assignment.
INSERT INTO public.permission_targets(key,kind,label,sort_order,is_assignable,meta)
VALUES ('module:debtor-kyc','module','Debtor KYC',1000,true,'{}'::jsonb)
ON CONFLICT (key) DO UPDATE SET label=EXCLUDED.label,is_assignable=true;

INSERT INTO public.app_modules
(module_key,target_key,label,description,section_key,sort_order,icon_key,is_active,is_assignable,show_in_navigation,min_nav_mode)
VALUES ('debtor-kyc','module:debtor-kyc','Debtor KYC',
 'Debtor classification and KYC profile workbench: complete, review and maintain debtor profiles.',
 'admin',14,NULL,true,true,true,'read')
ON CONFLICT(module_key) DO UPDATE SET
 target_key=EXCLUDED.target_key,label=EXCLUDED.label,description=EXCLUDED.description,
 section_key=EXCLUDED.section_key,sort_order=EXCLUDED.sort_order,min_nav_mode='read',
 is_active=true,is_assignable=true,show_in_navigation=true,updated_at=now();

INSERT INTO public.app_module_clients(module_key,client_key,route_path,nav_enabled,launch_mode)
VALUES ('debtor-kyc','pwa','public/shared/debtor-kyc.html',true,'direct'),
       ('debtor-kyc','electron','public/shared/debtor-kyc.html',true,'direct')
ON CONFLICT(module_key,client_key) DO UPDATE SET
 route_path=EXCLUDED.route_path,nav_enabled=true,launch_mode='direct',updated_at=now();

-- Representative pre-migration data for the data-preservation check (EA-NATIVE-PREP). Test-only; never deployed.
-- Mirrors the production shape: IMPORT source lines + working rows (verified and in progress), one approved formulation with lines and evidence
-- (the Product 262 shape), an unprepared licensed product, a product with a dossier only, QC preparation and support documents.
\set ON_ERROR_STOP on
select test.seed_users();
select test.seed_ready_product(2601, 'Seed Ready Classical');
select test.seed_ready_product(2602, 'Seed Ready Proprietary', 'Proprietary');
select test.seed_product(2603, 'Seed In Progress'); select test.seed_resolution(2603); select test.seed_composition(2603, 3, 'IN_REVIEW', 'NONE', true);
select test.seed_product(2604, 'Seed Source Only'); select test.seed_resolution(2604); select test.seed_composition(2604, 2, 'PENDING', 'NONE', false);
select test.seed_product(2605, 'Seed Dossier Only');
insert into public.products(id, item) values (2606, 'Seed Unprepared'); insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (2606, 'Seed Unprepared', 'ACTIVE', 'Classical', 'Ayurveda');
select test.seed_ready_product(2607, 'Seed Portal Verified'); select test.mark_pd_portal_verified(2607);

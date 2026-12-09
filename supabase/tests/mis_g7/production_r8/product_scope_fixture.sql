
SET test.capabilities='role:ei-lens-production';

ALTER TABLE public.products ADD COLUMN sub_group_id bigint, ADD COLUMN status text;
CREATE TABLE public.categories(id bigint PRIMARY KEY,category_name text);
CREATE TABLE public.sub_categories(id bigint PRIMARY KEY,category_id bigint,subcategory_name text);
CREATE TABLE public.product_groups(id bigint PRIMARY KEY,sub_category_id bigint,group_name text);
CREATE TABLE public.sub_groups(id bigint PRIMARY KEY,product_group_id bigint,sub_group_name text);
INSERT INTO public.categories VALUES (1,'Category A'),(2,'Category B');
INSERT INTO public.sub_categories VALUES (1,1,'Sub A'),(2,2,'Sub B');
INSERT INTO public.product_groups VALUES (1,1,'Group A'),(2,2,'Group B');
INSERT INTO public.sub_groups VALUES (1,1,'Subgroup A'),(2,2,'Subgroup B');
UPDATE public.products SET sub_group_id=id,status=CASE WHEN id=1 THEN 'Active' ELSE 'Inactive' END;
INSERT INTO public.products(id,item,uom_base,status) VALUES(3,'Unclassified','Kg','Inactive');
CREATE TEMP TABLE baseline AS SELECT mode,CASE WHEN mode='pipeline' THEN public.ei_production_performance(mode,p_export=>true) ELSE public.ei_production_performance(mode,'2026-11-01','2026-11-10',p_export=>true) END AS result FROM unnest(ARRAY['summary','manufacturing','filling-packing','exceptions','pipeline']) mode;


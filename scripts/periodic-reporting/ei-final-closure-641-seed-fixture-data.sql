-- Fixture data for the seed test: the 21 grouped production stock rows observed read-only on 2026-12-22 (raw Tally names, godown labels, qty, value).
INSERT INTO public.categories VALUES (1,'Fixture Category'); INSERT INTO public.sub_categories VALUES (1,1,'Fixture Subcategory'); INSERT INTO public.product_groups VALUES (1,1,'Fixture Group'),(9,1,'Fixture Misc Group');
INSERT INTO public.sub_groups(id, product_group_id, sub_group_name) VALUES (1, 1, 'Fixture manufactured'), (65, 9, 'Fixture traded bucket') ON CONFLICT DO NOTHING;
INSERT INTO public.godowns(id,code) VALUES (1,'HO_IK'),(2,'KKD'),(3,'HO_OK') ON CONFLICT DO NOTHING;
INSERT INTO public.godown_aliases(alias_text,godown_id) VALUES ('Head Office Depot - IK',1),('Kozhikode Depot',2),('Head Office Depot - OK',3);
INSERT INTO public.fixture_permissions VALUES ('00000000-0000-0000-0000-0000000000f1','module:manage-products',true),('00000000-0000-0000-0000-0000000000f1','module:tally-inv-mapping',true);
INSERT INTO public.tally_stock_by_name(as_of_date, godown_label, tally_item_name, qty_units, stock_value) VALUES
 ('2026-12-22','Head Office Depot - IK','AGARBATHI - JASMIN 27 GM',2064,28703.02),('2026-12-22','Kozhikode Depot','AGARBATHI - JASMIN 27 GM',696,9678.92),
 ('2026-12-22','Head Office Depot - IK','AGARBATHI - RAAT RANI 27 GM',804,11181.31),('2026-12-22','Kozhikode Depot','AGARBATHI - RAAT RANI 27 GM',240,3337.7),
 ('2026-12-22','Head Office Depot - IK','AGARBATHI - SANDAL 27 GM',756,10513.77),('2026-12-22','Kozhikode Depot','AGARBATHI - SANDAL 27 GM',468,6508.52),
 ('2026-12-22','Head Office Depot - IK','CHARMA MAHIMA 15 GM(Sample)',166,493.02),
 ('2026-12-22','Head Office Depot - IK','CHARMA MAHIMA 75 GM',592,11094.08),('2026-12-22','Kozhikode Depot','CHARMA MAHIMA 75 GM',696,13043.04),
 ('2026-12-22','Head Office Depot - OK','CHARMA MAHIMA 75 GM - ?35/-',54,1201.5),('2026-12-22','Head Office Depot - OK','CHARMA MAHIMA 75 GM MRP ?68/-',1388,62920.82),
 ('2026-12-22','Head Office Depot - IK','CHARMA SUDHI 15 GM(Sample)',447,1484.04),
 ('2026-12-22','Head Office Depot - IK','CHARMA SUDHI 75 GM',72,1349.28),('2026-12-22','Kozhikode Depot','CHARMA SUDHI 75 GM',861,16135.14),
 ('2026-12-22','Head Office Depot - OK','CHARMA SUDHI 75 GM - ?35/-',150,0),('2026-12-22','Head Office Depot - OK','CHARMA SUDHI 75 GM MRP ?68/-',1102,49955.86),
 ('2026-12-22','Head Office Depot - OK','HONEY 250 GM',18,1448.64),
 ('2026-12-22','Head Office Depot - IK','KRIPA VIRGIN COCONUT OIL 100 ML',20,1485.8),('2026-12-22','Kozhikode Depot','KRIPA VIRGIN COCONUT OIL 100 ML',86,6388.94),
 ('2026-12-22','Head Office Depot - IK','NALLAMANGALAM-BLUE 150 GM',725,12905.0),('2026-12-22','Kozhikode Depot','NALLAMANGALAM-BLUE 150 GM',468,8330.4),
 -- one already-mapped manufactured row and one genuine exception that must survive untouched
 ('2026-12-22','Head Office Depot - IK','EXISTING MAPPED PRODUCT 100 ML',10,1000),('2026-12-22','Head Office Depot - IK','GENUINELY UNKNOWN 1 KG',3,300);
INSERT INTO public.products(id,item,sub_group_id,status) VALUES (900,'Existing Mapped Product',1,'Active');
-- legacy ACTIVE manufactured SKU (predates the activation guard in the fixture)
ALTER TABLE public.product_skus DISABLE TRIGGER trg_sku_activation_completeness_guard;
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) VALUES (9000,900,100,'mL',true);
ALTER TABLE public.product_skus ENABLE TRIGGER trg_sku_activation_completeness_guard;
INSERT INTO public.sku_aliases(alias_text,sku_id) VALUES ('EXISTING MAPPED PRODUCT 100 ML',9000);
TRUNCATE app_private.ei_sales_refresh_log;

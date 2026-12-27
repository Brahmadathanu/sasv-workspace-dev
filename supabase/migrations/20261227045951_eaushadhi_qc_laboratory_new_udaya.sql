insert into regulatory.portal_option (portal_code, domain_code, external_id, label, source_context, is_active, first_seen_at, last_seen_at, notes, parent_domain_code, parent_external_id)
select 'E_AUSHADHI', 'QC_LABORATORY', '2215', 'NEW UDAYA PHARMACY AND AYURVEDIC LABORATORIES',
  jsonb_build_object('source_route', '/admin/addQCRegister', 'source_control', 'DOM:select#lab_name',
    'portal_value', 'NEW UDAYA PHARMACY AND AYURVEDIC LABORATORIES', 'captured_at', '2026-12-27',
    'portal_address', 'Door No. 55/3235 Old No .28/3167, Raveendran Road, Kadavanthra, Ernakulam, Kerala 682020'),
  true, now(), now(), 'Added singly on the owner''s instruction; reference only', '', ''
where not exists (select 1 from regulatory.portal_option where portal_code = 'E_AUSHADHI' and domain_code = 'QC_LABORATORY' and external_id = '2215');
-- canonical_documents_prod_bodies_20261225.sql — TEST INFRASTRUCTURE ONLY (disposable databases; never production).
-- The reduced fixture catalog carries older bodies for six functions that the canonical-documents migration replaces. This file installs the
-- production bodies, transcribed from the live catalog (read-only inspection 2026-12-25, project qhmoqtxpeasamtlxaoak), so that the migration is proven
-- against the audited production text and not against a stand-in. The md5 of pg_get_functiondef is asserted for every one of them against the value
-- measured on production; a transcription error therefore aborts the run instead of weakening a test.
--   regulatory.eaushadhi_qc_report_reserve_v1          f602c0ba8ba437f44eec087745597747
--   regulatory.eaushadhi_qc_report_register_v1         2860cb6278d29090e909eae4cf51eac0
--   regulatory.eaushadhi_qc_preparation_verify_v2      516629d2fb4c31187d3e72d671c37f5e
--   regulatory.eaushadhi_qc_preparation_review_v1      e2b575a4f68f6ca82fd09d22fbeb859d
--   public.rpc_eaushadhi_document_upload_contract      5bb91bb60e9d344183e725bf6f20d0f0
--   public.eaushadhi_qc_report_path_locked             3cc6ccdd365fb8a3a562cb6e61f5c9eb
\set ON_ERROR_STOP on
set client_min_messages = warning;

CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_report_reserve_v1(p_product_id integer, p_preparation_id uuid, p_expected_row_version bigint, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
declare v_prep regulatory.eaushadhi_qc_preparation%rowtype;
 v_name text;v_slug text;v_version integer;v_file text;v_path text;v_new regulatory.eaushadhi_qc_report_reservation%rowtype;
begin
 if p_actor is null or p_preparation_id is null or p_expected_row_version is null then
   raise exception using errcode='22023',message='QC reservation identity required';
 end if;
 select * into v_prep from regulatory.eaushadhi_qc_preparation
 where preparation_id=p_preparation_id for update;
 if not found or v_prep.product_id is distinct from p_product_id then
   raise exception using errcode='P0002',message='QC preparation not found for product';
 end if;
 if v_prep.row_version is distinct from p_expected_row_version then
   raise exception using errcode='40001',message='Stale QC preparation version';
 end if;
 if not exists(select 1 from regulatory.product_dossier
   where product_id=p_product_id and scope_decision='IN_SCOPE') then
   raise exception using errcode='23514',message='Product is not in scope';
 end if;
 select coalesce(nullif(btrim(d.portal_product_name),''),p.item)
 into v_name from regulatory.product_dossier d join public.products p on p.id=d.product_id
 where d.product_id=p_product_id;
 v_slug:=regulatory.eaushadhi_document_filename_slug(v_name);
 if nullif(v_slug,'') is null then v_slug:='PRODUCT'; end if;
 if v_slug !~ '^[A-Z0-9_]+$' then
   raise exception using errcode='23514',message='Invalid governed QC report filename slug';
 end if;
 -- Serialize reservations for one preparation, including concurrent callers.
 perform pg_advisory_xact_lock(hashtextextended('eaushadhi:qc-report:'||p_preparation_id::text,0));
 select coalesce(max(version_no),0)+1 into v_version
 from regulatory.eaushadhi_qc_report_reservation where preparation_id=p_preparation_id;
 v_file:=format('EAUSHADHI_P%s_%s_QC_TEST_REPORT_V%s.pdf',
   lpad(p_product_id::text,4,'0'),v_slug,lpad(v_version::text,2,'0'));
 v_path:=format('qc-test-report/%s/%s/%s',p_product_id,p_preparation_id,v_file);
 insert into regulatory.eaushadhi_qc_report_reservation(
   preparation_id,product_id,version_no,preparation_row_version,
   expected_storage_path,expected_file_name,reserved_by)
 values(p_preparation_id,p_product_id,v_version,p_expected_row_version,v_path,v_file,p_actor)
 returning * into v_new;
 insert into regulatory.eaushadhi_qc_report_event(reservation_id,event_type,event_payload,actor)
 values(v_new.reservation_id,'RESERVED',
 jsonb_build_object('product_id',p_product_id,'version_no',v_version,'path',v_path),p_actor);
 return jsonb_build_object('reservation_id',v_new.reservation_id,'product_id',p_product_id,
 'preparation_id',p_preparation_id,'version_no',v_version,'bucket','eaushadhi-evidence',
 'expected_file_name',v_file,'expected_storage_path',v_path,'extension','pdf',
 'integrity_status','UNVERIFIED_BYTES','preparation_row_version',p_expected_row_version);
end $function$
;

CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_report_register_v1(p_reservation_id uuid, p_expected_row_version bigint, p_object_id uuid, p_original_upload_file_name text, p_claimed_sha256 text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'storage', 'extensions', 'pg_temp'
AS $function$
declare v_res regulatory.eaushadhi_qc_report_reservation%rowtype;
 v_prep regulatory.eaushadhi_qc_preparation%rowtype;
 v_object storage.objects%rowtype;v_asset_id bigint;
 v_size bigint;v_mime text;v_prep_id uuid;
begin
 if p_actor is null or p_reservation_id is null or p_object_id is null
   or p_expected_row_version is null or nullif(btrim(p_original_upload_file_name),'') is null
   or p_claimed_sha256 !~ '^[0-9a-f]{64}$' or p_claimed_sha256 is null then
   raise exception using errcode='22023',message='Invalid QC report registration arguments';
 end if;
 -- R3 lock order: preparation FOR UPDATE first, then reservation FOR UPDATE (same order as verify_v2/reserve_v1).
 select r.preparation_id into v_prep_id from regulatory.eaushadhi_qc_report_reservation r
 where r.reservation_id=p_reservation_id;
 if not found then raise exception using errcode='P0002',message='QC report reservation missing'; end if;
 select * into v_prep from regulatory.eaushadhi_qc_preparation
 where preparation_id=v_prep_id for update;
 select * into v_res from regulatory.eaushadhi_qc_report_reservation
 where reservation_id=p_reservation_id for update;
 if not found then raise exception using errcode='P0002',message='QC report reservation missing'; end if;
 if v_res.preparation_id is distinct from v_prep_id or v_prep.product_id<>v_res.product_id or
   v_prep.row_version is distinct from p_expected_row_version or
   v_res.preparation_row_version is distinct from p_expected_row_version then
   raise exception using errcode='40001',message='Stale or mismatched QC preparation';
 end if;
 select * into v_object from storage.objects
 where id=p_object_id and bucket_id=v_res.expected_bucket
 and name=v_res.expected_storage_path and archived_at is null
 and coalesce(is_delete_marker,false)=false;
 if not found then raise exception using errcode='23514',message='Reserved QC storage object missing'; end if;
 v_mime:=lower(coalesce(v_object.metadata->>'mimetype',''));
 if v_mime<>'application/pdf' then
   raise exception using errcode='23514',message='QC report must be PDF';
 end if;
 if coalesce(v_object.metadata->>'size','') !~ '^[0-9]+$' then
   raise exception using errcode='23514',message='QC report object size is unavailable';
 end if;
 v_size:=(v_object.metadata->>'size')::bigint;
 if v_size<=0 or v_size>2097152 then
   raise exception using errcode='23514',message='QC PDF must be 2 MB or smaller';
 end if;
 if v_res.status='REGISTERED' then
   if v_res.storage_object_id=p_object_id and v_res.claimed_sha256=p_claimed_sha256
     and v_res.original_upload_file_name=p_original_upload_file_name
     and v_res.storage_object_version is not distinct from v_object.version
     and exists(select 1 from regulatory.document_asset da
       where da.id=v_res.document_asset_id and da.is_active
       and da.document_type='QC_TEST_REPORT' and da.file_size_bytes=v_size
       and da.mime_type='application/pdf' and da.storage_bucket=v_res.expected_bucket
       and da.storage_path=v_res.expected_storage_path
       and da.content_sha256=p_claimed_sha256) then
     return jsonb_build_object('reservation_id',v_res.reservation_id,
       'document_asset_id',v_res.document_asset_id,'integrity_status',v_res.integrity_status,
       'idempotent',true);
   end if;
   raise exception using errcode='23505',message='Conflicting QC report registration';
 end if;
 if v_res.status<>'RESERVED' then
   raise exception using errcode='23514',message='QC reservation is not active';
 end if;
 -- Important: this is unverified caller-supplied SHA, NOT a hash of stored bytes.
 insert into regulatory.document_asset(document_type,storage_bucket,storage_path,
 original_file_name,mime_type,file_size_bytes,content_sha256,generation_status,is_active,
 metadata_json,created_by)
 values('QC_TEST_REPORT',v_res.expected_bucket,v_res.expected_storage_path,
 v_res.expected_file_name,'application/pdf',v_size,p_claimed_sha256,'PENDING',true,
 jsonb_build_object('qc_preparation_id',v_res.preparation_id,
 'qc_reservation_id',v_res.reservation_id,'original_upload_file_name',p_original_upload_file_name,
 'storage_object_id',v_object.id,'storage_object_version',v_object.version,
 'integrity_status','UNVERIFIED_BYTES'),p_actor)
 returning id into v_asset_id;
 update regulatory.eaushadhi_qc_report_reservation set status='REGISTERED',
 document_asset_id=v_asset_id,storage_object_id=v_object.id,
 storage_object_version=v_object.version,
 original_upload_file_name=p_original_upload_file_name,claimed_sha256=p_claimed_sha256,
 registered_by=p_actor,registered_at=now()
 where reservation_id=p_reservation_id;
 insert into regulatory.eaushadhi_qc_report_event(reservation_id,event_type,event_payload,actor)
 values(p_reservation_id,'REGISTERED',jsonb_build_object(
 'document_asset_id',v_asset_id,'storage_object_id',v_object.id,
 'storage_object_version',v_object.version,'integrity_status','UNVERIFIED_BYTES'),p_actor);
 return jsonb_build_object('reservation_id',p_reservation_id,'document_asset_id',v_asset_id,
 'integrity_status','UNVERIFIED_BYTES','idempotent',false);
end $function$
;

CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_preparation_verify_v2(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_fact_evidence jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
declare v_row regulatory.eaushadhi_qc_preparation%rowtype; r regulatory.eaushadhi_qc_report_reservation%rowtype;
  v_review jsonb; v_hash text; v_evt bigint; v_binding bigint; v_fact text[]; v_obj_ok boolean;
begin
  if p_actor is null or p_preparation_id is null or p_expected_row_version is null then
    raise exception using errcode='22023', message='Actor, draft ID and version required'; end if;
  select * into v_row from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id for update;
  if not found then raise exception using errcode='P0002', message='QC draft missing'; end if;
  if v_row.row_version is distinct from p_expected_row_version then
    raise exception using errcode='40001', message='Stale QC draft version'; end if;
  if v_row.preparation_status='VERIFIED' then
    raise exception using errcode='23514', message='QC draft already source verified'; end if;
  v_review := regulatory.eaushadhi_qc_preparation_review_v1(v_row.draft_payload);
  if (v_review->>'source_verified_eligible')::boolean is distinct from true then
    raise exception using errcode='23514', message='QC draft source verification requires complete human-entered fields'; end if;
  if p_attest is distinct from true then
    raise exception using errcode='23514', message='ATTESTATION_REQUIRED'; end if;
  v_fact := regulatory.eaushadhi_qc_fact_evidence_reasons_v1(p_fact_evidence);
  if cardinality(v_fact) > 0 then
    raise exception using errcode='23514', message='FACT_EVIDENCE_INCOMPLETE: '||array_to_string(v_fact, ','); end if;
  -- latest REGISTERED report (RESERVED newer versions are ignored)
  select * into r from regulatory.eaushadhi_qc_report_reservation
   where preparation_id=v_row.preparation_id and status='REGISTERED'
   order by version_no desc limit 1 for share;
  if not found then raise exception using errcode='23514', message='REPORT_NOT_REGISTERED'; end if;
  if r.product_id <> v_row.product_id then raise exception using errcode='23514', message='REPORT_PRODUCT_MISMATCH'; end if;
  if r.integrity_status <> 'VERIFIED_BYTES' then
    raise exception using errcode='23514', message='REPORT_BYTES_NOT_VERIFIED'; end if;
  if (v_row.draft_payload->>'report_sha256') is distinct from r.verified_sha256 then
    raise exception using errcode='23514', message='PAYLOAD_SHA_NOT_VERIFIED_BYTES'; end if;
  if (v_row.draft_payload->>'report_filename') is distinct from r.expected_file_name then
    raise exception using errcode='23514', message='PAYLOAD_FILENAME_MISMATCH'; end if;
  select exists(select 1 from storage.objects o
     where o.id=r.storage_object_id and o.bucket_id=r.expected_bucket and o.name=r.expected_storage_path
       and o.version=r.storage_object_version and o.archived_at is null
       and coalesce(o.is_delete_marker,false)=false
       and (o.metadata->>'size') = r.verified_size_bytes::text) into v_obj_ok;
  if not v_obj_ok then raise exception using errcode='40001', message='OBJECT_CHANGED_OR_MISSING'; end if;
  if not exists(select 1 from regulatory.document_asset da where da.id=r.document_asset_id and da.is_active
       and da.generation_status='VERIFIED' and da.metadata_json->>'verified_sha256'=r.verified_sha256) then
    raise exception using errcode='23514', message='ASSET_NOT_VERIFIED'; end if;
  select event_id into v_evt from regulatory.eaushadhi_qc_report_event
   where reservation_id=r.reservation_id and event_type='BYTES_VERIFIED' order by event_id desc limit 1;
  if v_evt is null then raise exception using errcode='23514', message='BYTE_EVENT_MISSING'; end if;

  v_hash := encode(extensions.digest(convert_to(v_row.draft_payload::text,'UTF8'),'sha256'),'hex');
  update regulatory.eaushadhi_qc_preparation
     set preparation_status='VERIFIED', verified_payload_hash=v_hash, verified_by=p_actor,
         verified_at=now(), row_version=row_version+1, updated_at=now(), updated_by=p_actor
   where preparation_id=p_preparation_id returning * into v_row;
  insert into regulatory.eaushadhi_qc_evidence_binding(preparation_id, preparation_row_version, verified_payload_hash,
     reservation_id, report_version_no, document_asset_id, storage_bucket, storage_path, storage_object_id,
     storage_object_version, verified_sha256, verified_size_bytes, bytes_checked_at, byte_event_id,
     attested_reviewed_against_report, fact_evidence, bound_by)
  values (v_row.preparation_id, v_row.row_version, v_hash, r.reservation_id, r.version_no, r.document_asset_id,
     r.expected_bucket, r.expected_storage_path, r.storage_object_id, r.storage_object_version, r.verified_sha256,
     r.verified_size_bytes, r.bytes_checked_at, v_evt, true, p_fact_evidence, p_actor)
  returning binding_id into v_binding;
  insert into regulatory.eaushadhi_qc_preparation_event(preparation_id, event_type, from_row_version, to_row_version,
     previous_payload, next_payload, actor, binding_id)
  values (v_row.preparation_id, 'SOURCE_VERIFIED', v_row.row_version-1, v_row.row_version,
     v_row.draft_payload, v_row.draft_payload, p_actor, v_binding);
  return jsonb_build_object('preparation_id', v_row.preparation_id, 'row_version', v_row.row_version,
     'preparation_status', v_row.preparation_status, 'verified_payload_hash', v_hash, 'binding_id', v_binding,
     'reservation_id', r.reservation_id, 'verified_sha256', r.verified_sha256);
end $function$
;

CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_preparation_review_v1(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
declare
  v_reasons text[]:=array[]::text[];
  v_key text;
  v_date text;
  v_date_value date;
  v_start date;
  v_end date;
  v_report date;
  v_term_code text;
  v_batch jsonb;
  v_seen text[]:=array[]::text[];
  v_number text;
begin
  if p_payload is null or jsonb_typeof(p_payload)<>'object' then
    return jsonb_build_object('source_verified_eligible',false,'reasons',jsonb_build_array('PAYLOAD_NOT_OBJECT'));
  end if;
  for v_key in select jsonb_object_keys(p_payload) loop
    if v_key <> all(array['testing_protocol_term_id','other_testing_protocol_text','study_start_date','study_end_date','date_basis','date_evidence_note','shelf_life_months','batches','report_date','report_date_evidence_note','quality_control_mode','source_report_issuer','source_report_approval_no','portal_laboratory_candidate','report_filename','report_sha256','report_evidence_note']) then
      v_reasons:=array_append(v_reasons,'UNSUPPORTED_KEY_'||v_key);
    end if;
  end loop;
  if nullif(btrim(p_payload->>'testing_protocol_term_id'),'') is null or (p_payload->>'testing_protocol_term_id') !~ '^[0-9]+$' then
    v_reasons:=array_append(v_reasons,'PROTOCOL_REQUIRED');
  else
    select code into v_term_code from regulatory.controlled_term
    where id=(p_payload->>'testing_protocol_term_id')::bigint and domain_code='QC_PROTOCOL' and is_active;
    if v_term_code is null then v_reasons:=array_append(v_reasons,'PROTOCOL_INVALID'); end if;
  end if;
  if v_term_code='OTHER' and nullif(btrim(p_payload->>'other_testing_protocol_text'),'') is null then
    v_reasons:=array_append(v_reasons,'OTHER_PROTOCOL_TEXT_REQUIRED');
  elsif v_term_code is not null and v_term_code<>'OTHER' and nullif(btrim(p_payload->>'other_testing_protocol_text'),'') is not null then
    v_reasons:=array_append(v_reasons,'OTHER_PROTOCOL_TEXT_UNEXPECTED');
  end if;
  for v_key in select unnest(array['study_start_date','study_end_date','report_date']) loop
    v_date:=p_payload->>v_key;
    if v_date is null or v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      v_reasons:=array_append(v_reasons,upper(v_key)||'_REQUIRED_OR_INVALID');
    else
      begin
        v_date_value:=to_date(v_date,'YYYY-MM-DD');
        if to_char(v_date_value,'YYYY-MM-DD')<>v_date then
          v_reasons:=array_append(v_reasons,upper(v_key)||'_INVALID');
        elsif v_key='study_start_date' then v_start:=v_date_value;
        elsif v_key='study_end_date' then v_end:=v_date_value;
        else v_report:=v_date_value;
        end if;
      exception when others then
        v_reasons:=array_append(v_reasons,upper(v_key)||'_INVALID');
      end;
    end if;
  end loop;
  if v_start is not null and v_end is not null and v_end<v_start then
    v_reasons:=array_append(v_reasons,'STUDY_DATE_ORDER_INVALID');
  end if;
  if v_start is not null and v_report is not null and v_report<v_start then
    v_reasons:=array_append(v_reasons,'REPORT_DATE_BEFORE_STUDY_START');
  end if;
  if p_payload->>'date_basis' is distinct from 'OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN'
    and v_term_code='OTHER' and lower(coalesce(p_payload->>'other_testing_protocol_text','')) like '%cross sectional%' then
    v_reasons:=array_append(v_reasons,'CROSS_SECTIONAL_DATE_BASIS_REQUIRED');
  end if;
  if nullif(btrim(p_payload->>'date_evidence_note'),'') is null then
    v_reasons:=array_append(v_reasons,'MANUAL_DATE_EVIDENCE_REQUIRED');
  end if;
  if nullif(btrim(p_payload->>'report_date_evidence_note'),'') is null then
    v_reasons:=array_append(v_reasons,'REPORT_DATE_CONFIRMATION_REQUIRED');
  end if;
  if (p_payload->>'shelf_life_months') is null or (p_payload->>'shelf_life_months') !~ '^[0-9]{1,4}$'
     or (p_payload->>'shelf_life_months')::integer=0 then
    v_reasons:=array_append(v_reasons,'SHELF_LIFE_REQUIRED');
  end if;
  if jsonb_typeof(p_payload->'batches') is distinct from 'array' or jsonb_array_length(coalesce(p_payload->'batches','[]'::jsonb))=0 then
    v_reasons:=array_append(v_reasons,'BATCHES_REQUIRED');
  else
    for v_batch in select value from jsonb_array_elements(p_payload->'batches') loop
      if jsonb_typeof(v_batch)<>'object' or nullif(btrim(v_batch->>'batch_no'),'') is null then
        v_reasons:=array_append(v_reasons,'BATCH_NUMBER_REQUIRED');
      else
        v_number:=btrim(v_batch->>'batch_no');
        if v_number=any(v_seen) then v_reasons:=array_append(v_reasons,'DUPLICATE_BATCH_NUMBER'); end if;
        v_seen:=array_append(v_seen,v_number);
      end if;
    end loop;
  end if;
  if p_payload->>'quality_control_mode' not in ('IN','OUT') or p_payload->>'quality_control_mode' is null then
    v_reasons:=array_append(v_reasons,'QC_MODE_REQUIRED');
  elsif p_payload->>'quality_control_mode'='OUT' and nullif(btrim(p_payload->>'source_report_issuer'),'') is null then
    v_reasons:=array_append(v_reasons,'SOURCE_REPORT_ISSUER_REQUIRED');
  end if;
  if nullif(btrim(p_payload->>'report_filename'),'') is null then
    v_reasons:=array_append(v_reasons,'REPORT_FILENAME_REQUIRED');
  end if;
  if coalesce(p_payload->>'report_sha256','') !~ '^[0-9a-f]{64}$' then
    v_reasons:=array_append(v_reasons,'REPORT_SHA256_REQUIRED');
  end if;
  if nullif(btrim(p_payload->>'report_evidence_note'),'') is null then
    v_reasons:=array_append(v_reasons,'REPORT_EVIDENCE_REQUIRED');
  end if;
  return jsonb_build_object('source_verified_eligible',coalesce(array_length(v_reasons,1),0)=0,'reasons',to_jsonb(v_reasons));
end $function$
;

CREATE OR REPLACE FUNCTION public.rpc_eaushadhi_document_upload_contract(p_product_id integer, p_document_purpose text, p_extension text DEFAULT 'pdf'::text)
 RETURNS TABLE(product_id integer, document_purpose text, version_no integer, expected_file_name text, expected_storage_path text, extension text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'pg_temp'
AS $function$
declare
  v_name text;
  v_slug text;
  v_ext text;
  v_version integer;
  v_purpose text;
begin
  perform public.rpc_eaushadhi_require_permission(false);

  v_purpose := upper(btrim(coalesce(p_document_purpose,'')));
  if v_purpose <> 'APPROVED_PRODUCT_COPY' then
    raise exception 'Unsupported governed e-Aushadhi document purpose: %', p_document_purpose;
  end if;

  v_ext := lower(ltrim(btrim(coalesce(p_extension,'pdf')), '.'));
  if v_ext not in ('pdf','jpg','jpeg','png') then
    raise exception 'Unsupported evidence file extension: %', p_extension;
  end if;

  select coalesce(nullif(btrim(d.portal_product_name),''), p.item)
    into v_name
  from regulatory.product_dossier d
  join public.products p on p.id=d.product_id
  where d.product_id=p_product_id
    and d.scope_decision='IN_SCOPE';

  if v_name is null then
    raise exception 'In-scope e-Aushadhi product not found: %', p_product_id;
  end if;

  v_slug := regulatory.eaushadhi_document_filename_slug(v_name);
  if nullif(v_slug,'') is null then
    v_slug := 'PRODUCT';
  end if;

  select count(*)::integer + 1
    into v_version
  from regulatory.product_document pd
  where pd.product_id=p_product_id
    and pd.document_purpose=v_purpose;

  return query
  select p_product_id,
         v_purpose,
         v_version,
         format('EAUSHADHI_P%s_%s_APPROVED_PRODUCT_COPY_V%s.%s',
                lpad(p_product_id::text,4,'0'),
                v_slug,
                lpad(v_version::text,2,'0'),
                v_ext),
         format('approved-product-copy/%s/%s',
                p_product_id,
                format('EAUSHADHI_P%s_%s_APPROVED_PRODUCT_COPY_V%s.%s',
                       lpad(p_product_id::text,4,'0'),
                       v_slug,
                       lpad(v_version::text,2,'0'),
                       v_ext)),
         v_ext;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.eaushadhi_qc_report_path_locked(p_bucket text, p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_bucket = 'eaushadhi-evidence' and p_name like 'qc-test-report/%' and exists(
    select 1 from regulatory.eaushadhi_qc_report_reservation r
     where r.expected_bucket = p_bucket and r.expected_storage_path = p_name and r.status = 'REGISTERED')
$function$
;
revoke all on function public.eaushadhi_qc_report_path_locked(text, text) from public, anon;
grant execute on function public.eaushadhi_qc_report_path_locked(text, text) to authenticated, service_role;

do $assert$
declare r record; v_md5 text;
begin
  for r in select * from (values
    ('regulatory','eaushadhi_qc_report_reserve_v1','f602c0ba8ba437f44eec087745597747'),
    ('regulatory','eaushadhi_qc_report_register_v1','2860cb6278d29090e909eae4cf51eac0'),
    ('regulatory','eaushadhi_qc_preparation_verify_v2','516629d2fb4c31187d3e72d671c37f5e'),
    ('regulatory','eaushadhi_qc_preparation_review_v1','e2b575a4f68f6ca82fd09d22fbeb859d'),
    ('public','rpc_eaushadhi_document_upload_contract','5bb91bb60e9d344183e725bf6f20d0f0'),
    ('public','eaushadhi_qc_report_path_locked','3cc6ccdd365fb8a3a562cb6e61f5c9eb')) t(sch, fn, expected) loop
    select md5(pg_get_functiondef(p.oid)) into v_md5 from pg_proc p where p.proname = r.fn and p.pronamespace = r.sch::regnamespace;
    if v_md5 is distinct from r.expected then raise exception 'fixture transcription differs from production: %.% md5 % (expected %)', r.sch, r.fn, v_md5, r.expected; end if;
  end loop;
end $assert$;

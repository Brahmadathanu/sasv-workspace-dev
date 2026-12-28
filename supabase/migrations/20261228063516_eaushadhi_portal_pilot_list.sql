create table regulatory.eaushadhi_portal_pilot (
  product_id integer not null references public.products (id),
  stage      text    not null check (stage in ('PRODUCT_DETAILS', 'COMPOSITION', 'QC_REGISTER')),
  note       text    not null check (length(btrim(note)) >= 10),
  added_by   uuid,
  added_at   timestamptz not null default now(),
  primary key (product_id, stage)
);
alter table regulatory.eaushadhi_portal_pilot enable row level security;
revoke all on regulatory.eaushadhi_portal_pilot from public, anon, authenticated;

insert into regulatory.eaushadhi_portal_pilot (product_id, stage, note)
select 262, s, 'First controlled product, carried over from the app lock.'
  from unnest(array['PRODUCT_DETAILS', 'COMPOSITION', 'QC_REGISTER']) s;

create or replace function regulatory.eaushadhi_portal_pilot_guard_v1()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  if not exists (select 1 from regulatory.eaushadhi_portal_pilot p where p.product_id = new.product_id and p.stage = tg_argv[0]) then
    raise exception using errcode = '42501', message = 'PORTAL_STAGE_NOT_OPEN',
      hint = 'This portal stage is not yet open for this product.';
  end if;
  perform regulatory.eaushadhi_portal_entry_require_v1(new.product_id);
  return new;
end;
$function$;

create trigger eaushadhi_portal_pilot_details before insert on regulatory.eaushadhi_worker_run
  for each row execute function regulatory.eaushadhi_portal_pilot_guard_v1('PRODUCT_DETAILS');
create trigger eaushadhi_portal_pilot_composition before insert on regulatory.eaushadhi_composition_run
  for each row execute function regulatory.eaushadhi_portal_pilot_guard_v1('COMPOSITION');
create trigger eaushadhi_portal_pilot_qc before insert on regulatory.eaushadhi_qc_prep_run
  for each row execute function regulatory.eaushadhi_portal_pilot_guard_v1('QC_REGISTER');

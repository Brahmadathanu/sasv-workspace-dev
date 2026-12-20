-- 07 — independent portal lifecycles and execution authority (edge cases 19-23, 25, 29, 30)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();

-- E19: Product Details portal-verified while Composition / QC are incomplete is NOT complete
select test.seed_product(701, 'PD Only'); select test.seed_dossier_complete(701); select test.seed_resolution(701);
select test.seed_pd(701, 'VERIFIED'); select test.mark_pd_portal_verified(701);
select test.eq('E19 PD lifecycle reports PORTAL_VERIFIED independently', test.row(701)->>'pd_portal_status', 'PORTAL_VERIFIED');
select test.ok('E19 one verified stage is not a complete product', not (test.row(701)->>'is_complete')::boolean and test.row(701)->>'overall_status' <> 'COMPLETE');
select test.ok('E19 composition and QC lifecycles are untouched', test.row(701)->>'cp_portal_status' = 'NOT_STARTED' and test.row(701)->>'qc_portal_status' = 'NOT_STARTED');
-- composition + QC data present and approved, only composition portal-verified
select test.seed_ready_product(702); select test.mark_cp_portal_verified(702);
select test.ok('E19 composition verified alone is not complete', not (test.row(702)->>'is_complete')::boolean);
select test.ok('E19 stage lifecycles stay independent (PD still ready, composition verified)', (test.row(702)->>'pd_portal_ready')::boolean and not (test.row(702)->>'cp_portal_ready')::boolean);
-- E20: composition already portal-verified is not re-entered
select test.ok('E20 composition already portal-verified is not offered for execution again', not (test.row(702)->>'cp_portal_ready')::boolean and test.row(702)->>'cp_portal_status' = 'PORTAL_VERIFIED');
-- E25: completed stage repeat fails closed; fully complete product offers no further portal action
select test.seed_ready_product(703); select test.mark_pd_portal_verified(703); select test.mark_cp_portal_verified(703); select test.mark_qc_portal_verified(703, null);
select test.eq('E25 fully verified product is COMPLETE', test.row(703)->>'overall_status', 'COMPLETE');
select test.ok('E25 no stage is offered again for any lifecycle', not (test.row(703)->>'pd_portal_ready')::boolean and not (test.row(703)->>'cp_portal_ready')::boolean and not (test.row(703)->>'qc_portal_ready')::boolean);
select test.ok('E25 complete product is not portal-ready and has no next action', not (test.row(703)->>'portal_ready')::boolean and test.row(703)->>'next_required_action' = 'NONE');
insert into regulatory.eaushadhi_qc_prep_run(armed_by, product_id, preparation_id, run_status) select test.u('editor'), 703, preparation_id, 'SAVE_ARMED' from regulatory.eaushadhi_qc_preparation where product_id = 703;
select test.ok('E25 a completed QC stage fails closed in the projection even with a fresh run recorded after', not (test.row(703)->>'qc_portal_ready')::boolean);
delete from regulatory.eaushadhi_qc_prep_run where product_id = 703;

-- E21: active run
select test.seed_ready_product(710);
select test.ok('E21 baseline portal ready', (test.row(710)->>'portal_ready')::boolean);
insert into regulatory.eaushadhi_worker_run(product_id, run_status, started_by) values (710, 'RUNNING', test.u('editor'));
select test.ok('E21 active run is reported as IN_FLIGHT and blocks new entry', test.has_blocker(710, 'ACTIVE_RUN') and not (test.row(710)->>'portal_ready')::boolean);
select test.ok('E21 active run id is exposed on the stage', (select (regulatory.eaushadhi_readiness_json_v1(v)->'product_details'->>'active_run_id') is not null from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 710));
select test.raises('E21 a second concurrent run is impossible (duplicate prevention)', $q$insert into regulatory.eaushadhi_worker_run(product_id, run_status, started_by) values (710, 'RUNNING', test.u('editor2'))$q$, '23505', null);
select test.ok('E21 an active run is not mislabelled as an unreconciled outcome', not test.has_blocker(710, 'AMBIGUOUS_SAVE_UNRECONCILED'));
select test.seed_ready_product(711);
insert into regulatory.eaushadhi_composition_run(product_id, run_status, armed_by) values (711, 'SAVE_ARMED', test.u('editor'));
select test.ok('E21 composition active run blocks entry', test.has_blocker(711, 'ACTIVE_RUN') and not (test.row(711)->>'portal_ready')::boolean);
select test.raises('E21 second composition run is impossible', $q$insert into regulatory.eaushadhi_composition_run(product_id, run_status, armed_by) values (711, 'SAVE_ARMED', test.u('editor2'))$q$, '23505', null);
select test.seed_ready_product(712);
insert into regulatory.eaushadhi_qc_prep_run(armed_by, product_id, preparation_id, run_status) select test.u('editor'), 712, preparation_id, 'SAVE_ARMED' from regulatory.eaushadhi_qc_preparation where product_id = 712;
select test.ok('E21 QC active run blocks entry', test.has_blocker(712, 'ACTIVE_RUN') and not (test.row(712)->>'portal_ready')::boolean);
select test.raises('E21 second QC run is impossible', $q$insert into regulatory.eaushadhi_qc_prep_run(armed_by, product_id, preparation_id, run_status) select test.u('editor'), 712, preparation_id, 'SAVE_ARMED' from regulatory.eaushadhi_qc_preparation where product_id = 712$q$, '23505', null);

-- E22: ambiguous Save is never treated as success and requires reconciliation
select test.seed_ready_product(720);
insert into regulatory.eaushadhi_worker_run(product_id, run_status, started_by, last_save_outcome) values (720, 'RUNNING', test.u('editor'), 'AMBIGUOUS');
select test.ok('E22 Product Details ambiguous Save is an EXECUTION blocker', test.has_blocker(720, 'AMBIGUOUS_SAVE_UNRECONCILED'));
select test.eq('E22 ambiguous Save drops to EXECUTION_BLOCKED', test.row(720)->>'overall_status', 'EXECUTION_BLOCKED');
select test.eq('E22 next action is reconciliation, not retry', test.row(720)->>'next_required_action', 'RECONCILE_PORTAL_OUTCOME');
select test.ok('E22 ambiguous Save is neither complete nor portal ready', not (test.row(720)->>'is_complete')::boolean and not (test.row(720)->>'portal_ready')::boolean);
select test.seed_ready_product(721);
insert into regulatory.eaushadhi_composition_run(product_id, run_status, armed_by) values (721, 'SAVE_AMBIGUOUS', test.u('editor'));
select test.ok('E22 composition ambiguous Save is an EXECUTION blocker', test.has_blocker(721, 'AMBIGUOUS_SAVE_UNRECONCILED') and test.row(721)->>'overall_status' = 'EXECUTION_BLOCKED');
select test.seed_ready_product(722);
insert into regulatory.eaushadhi_qc_prep_run(armed_by, product_id, preparation_id, run_status, save_outcome) select test.u('editor'), 722, preparation_id, 'SAVE_AMBIGUOUS', 'AMBIGUOUS' from regulatory.eaushadhi_qc_preparation where product_id = 722;
select test.ok('E22 QC ambiguous Save is an EXECUTION blocker', test.has_blocker(722, 'AMBIGUOUS_SAVE_UNRECONCILED') and test.row(722)->>'overall_status' = 'EXECUTION_BLOCKED');
select test.ok('E22 an ambiguous run is not double counted as an active run', not test.has_blocker(722, 'ACTIVE_RUN'));
-- QC run recorded SAVE_CONFIRMED with an ambiguous outcome is not FULLY_VERIFIED
select test.seed_ready_product(723);
insert into regulatory.eaushadhi_qc_prep_run(armed_by, product_id, preparation_id, run_status, save_outcome) select test.u('editor'), 723, preparation_id, 'SAVE_CONFIRMED', 'AMBIGUOUS' from regulatory.eaushadhi_qc_preparation where product_id = 723;
select test.ok('E22 SAVE_CONFIRMED without FULLY_VERIFIED is not portal verified', test.row(723)->>'qc_portal_status' <> 'PORTAL_VERIFIED' and not (test.row(723)->>'is_complete')::boolean);

-- E23: duplicate portal row
select test.seed_ready_product(730); select test.mark_pd_portal_verified(730); select test.mark_cp_portal_verified(730);
update regulatory.eaushadhi_composition_stage set latest_evidence = '{"planner":{"duplicates":[{"line":1}],"conflicts":[],"missing":[],"extras":[]}}' where product_id = 730;
select test.ok('E23 duplicate portal row is surfaced', test.has_blocker(730, 'DUPLICATE_PORTAL_ROW') and test.row(730)->>'overall_status' = 'EXECUTION_BLOCKED');
select test.ok('E23 duplicate portal row prevents completion', not (test.row(730)->>'is_complete')::boolean);
update regulatory.eaushadhi_composition_stage set latest_evidence = '{"planner":{"duplicates":[],"conflicts":[{"line":1}],"missing":[],"extras":[]}}' where product_id = 730;
select test.ok('E23 conflicting portal row is surfaced separately', test.has_blocker(730, 'PORTAL_ROW_CONFLICT') and not test.has_blocker(730, 'DUPLICATE_PORTAL_ROW'));

-- E29: data readiness is not execution authority; Product 262 style gate governs
select test.seed_ready_product(262, 'Pilot Product'); select test.seed_ready_product(740, 'Non Pilot');
insert into regulatory.eaushadhi_portal_entry_gate(product_id, enabled, notes) values (262, true, 'controlled pilot');
select test.ok('E29 only the gated pilot product carries execution authority', (test.row(262)->>'gate_enabled')::boolean and not (test.row(740)->>'gate_enabled')::boolean);
select test.ok('E29 both are data-ready but only the pilot is execution-authorized', (test.row(262)->>'portal_ready')::boolean and (test.row(740)->>'portal_ready')::boolean
   and (select (regulatory.eaushadhi_readiness_json_v1(v)->'composition'->>'execution_authorized')::boolean from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 262)
   and not (select (regulatory.eaushadhi_readiness_json_v1(v)->'composition'->>'execution_authorized')::boolean from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 740));
select test.raises('E29 the live gate refuses a non-pilot product', $q$select regulatory.eaushadhi_portal_entry_require_v1(740)$q$, '42501', 'PORTAL_ENTRY_NOT_ENABLED%');
select test.ok('E29 the live gate admits the pilot product', (select regulatory.eaushadhi_portal_entry_require_v1(262) is null or true));
select test.ok('E29 no bulk execution surface exists: no RPC takes a product id list and starts a portal run', not exists (
   select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'rpc_eaushadhi%'
     and p.proname ~* '(bulk|batch).*(run|execute|enter|portal)|(run|execute|enter).*(bulk|batch)'));

-- E30: final Submit is never authorised
select test.seed_ready_product(750);
update regulatory.eaushadhi_product_workflow set entry_status = 'SUBMITTED', entered_at = now() - interval '30 minutes', portal_verified_at = now() - interval '20 minutes', submitted_at = now() - interval '10 minutes', submitted_by = test.u('approver') where product_id = 750;
select test.ok('E30 a SUBMITTED workflow is flagged as an unauthorised final submit', test.has_blocker(750, 'FINAL_SUBMIT_NOT_AUTHORIZED'));
select test.ok('E30 submitted product is neither complete nor portal ready', not (test.row(750)->>'is_complete')::boolean and not (test.row(750)->>'portal_ready')::boolean and test.row(750)->>'overall_status' = 'EXECUTION_BLOCKED');
select test.ok('E30 no RPC for final submit exists in the public API', not exists (
   select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname ~* 'submit'));
select test.ok('E30 the projection never reports submit authority', not exists (
   select 1 from regulatory.v_eaushadhi_server_readiness_v1 r, unnest(r.blockers) b where b = 'NEXT:SUBMIT') and not exists (
   select 1 from regulatory.v_eaushadhi_server_readiness_v1 where next_required_action ilike '%SUBMIT%'));
rollback;

-- TEST only, synthetic data only. Order objects are new and own nothing referenced elsewhere: they go, the ledger constraints and the recovery list return to the RFQ-only foundation text.
-- Order ledger rows and grants must go first (the constraints would refuse to narrow while they exist).
-- The ledger and the history are append-only by trigger: for this rollback ONLY, the two triggers are disabled around the removal of the synthetic order rows and enabled again in the same transaction.
alter table dpg_txn.event disable trigger event_immutable;
alter table dpg_txn.attempt disable trigger attempt_immutable;
delete from dpg_txn.event where subject_kind = 'order';
delete from dpg_txn.access_grant where subject_kind = 'order';
delete from dpg_txn.attempt where operation = 'order.submit';
alter table dpg_txn.event enable trigger event_immutable;
alter table dpg_txn.attempt enable trigger attempt_immutable;
drop function dpg_txn.order_submit(bytea, text, text, jsonb);
drop function dpg_txn.order_read(bytea, text);
drop function dpg_txn.order_view(uuid);
drop table dpg_txn.purchase_line;
drop table dpg_txn.purchase;
drop function dpg_txn.trg_purchase_identity();
alter table dpg_txn.event drop constraint event_subject_kind_check;
alter table dpg_txn.event add constraint event_subject_kind_check check (subject_kind in ('rfq'));
alter table dpg_txn.attempt drop constraint attempt_subject_kind_check;
alter table dpg_txn.attempt add constraint attempt_subject_kind_check check (subject_kind in ('rfq'));
alter table dpg_txn.attempt drop constraint attempt_operation_check;
alter table dpg_txn.attempt add constraint attempt_operation_check check (operation in ('rfq.submit'));
alter table dpg_txn.access_grant drop constraint access_grant_subject_kind_check;
alter table dpg_txn.access_grant add constraint access_grant_subject_kind_check check (subject_kind in ('rfq'));
create or replace function dpg_txn.submissions_list(p_token_hash bytea) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('attemptId', a.attempt_id, 'origin', a.origin, 'code', r.code, 'kind', 'rfq', 'status', r.status,
             'createdAt', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'submittedLines', a.submitted_lines) order by a.created_at desc, a.attempt_id)
    from dpg_txn.attempt a join dpg_txn.rfq r on r.id = a.subject_id and a.subject_kind = 'rfq'
    where a.principal_id = pid and dpg_txn.grant_active(pid, a.subject_kind, a.subject_id)), '[]'::jsonb));
end
$fn$;

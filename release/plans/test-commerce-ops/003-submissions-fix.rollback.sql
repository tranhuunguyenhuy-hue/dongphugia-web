-- restores the submissions_list of test-commerce-orders
create or replace function dpg_txn.submissions_list(p_token_hash bytea) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(x.j order by x.created_at desc, x.attempt_id) from (
      select a.created_at, a.attempt_id, jsonb_build_object('attemptId', a.attempt_id, 'origin', a.origin, 'code', r.code, 'kind', 'rfq', 'status', r.status,
               'createdAt', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'submittedLines', a.submitted_lines) j
        from dpg_txn.attempt a join dpg_txn.rfq r on r.id = a.subject_id and a.subject_kind = 'rfq'
       where a.principal_id = pid and dpg_txn.grant_active(pid, a.subject_kind, a.subject_id)
      union all
      select a.created_at, a.attempt_id, jsonb_build_object('attemptId', a.attempt_id, 'origin', a.origin, 'code', o.code, 'kind', 'order', 'status', o.status,
               'createdAt', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'submittedLines', a.submitted_lines) j
        from dpg_txn.attempt a join dpg_txn.purchase o on o.id = a.subject_id and a.subject_kind = 'order'
       where a.principal_id = pid and dpg_txn.grant_active(pid, a.subject_kind, a.subject_id)) x), '[]'::jsonb));
end
$fn$;

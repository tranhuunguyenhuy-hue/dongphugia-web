-- #704 forward fix (found by the ordinary Staging verification): the recovery list joined every ledger attempt of a subject, so an RFQ/order that was also accepted, adjusted,
-- changed or consented appeared several times. One row per accessible subject; the grant, not the ledger, decides what is listed.
create or replace function dpg_txn.submissions_list(p_token_hash bytea) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  -- ONE row per subject the principal can currently access. The ledger also holds quote / adjustment / change / consent attempts of the same subjects; only the submission attempt
  -- contributes the attemptId. Orders created by accepting a quote have no submission attempt (attemptId is null) and are listed from their grant.
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(x.j order by x.created_at desc, x.code) from (
      select r.created_at, r.code, jsonb_build_object('attemptId', a.attempt_id, 'origin', a.origin, 'code', r.code, 'kind', 'rfq', 'status', r.status,
               'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'submittedLines', a.submitted_lines) j
        from dpg_txn.rfq r left join dpg_txn.attempt a on a.operation = 'rfq.submit' and a.subject_kind = 'rfq' and a.subject_id = r.id and a.principal_id = pid
       where dpg_txn.grant_active(pid, 'rfq', r.id)
      union all
      select o.created_at, o.code, jsonb_build_object('attemptId', a.attempt_id, 'origin', coalesce(a.origin, 'quote'), 'code', o.code, 'kind', 'order', 'status', o.status,
               'createdAt', to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'submittedLines', a.submitted_lines) j
        from dpg_txn.purchase o left join dpg_txn.attempt a on a.operation = 'order.submit' and a.subject_kind = 'order' and a.subject_id = o.id and a.principal_id = pid
       where dpg_txn.grant_active(pid, 'order', o.id)) x), '[]'::jsonb));
end
$fn$;

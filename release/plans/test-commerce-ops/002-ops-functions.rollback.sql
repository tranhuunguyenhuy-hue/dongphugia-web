-- TEST only: removes the staff/quote/change functions of this plan and restores the previous text of the four functions it replaced (order_view, rfq_view, rfq_read, admin_rfq_get).
-- The replaced functions go back first: the new order_view/rfq_view call the helpers that are dropped afterwards.
create or replace function dpg_txn.order_view(p_order uuid) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object(
    'code', o.code, 'kind', 'order', 'status', o.status, 'origin', 'retail',
    'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'brand', l.brand, 'name', l.name, 'finish', l.option_label,
                 'qty', l.qty, 'unitSellingVnd', l.unit_vnd, 'unitListVnd', l.list_vnd, 'unitVoucherVnd', l.unit_voucher_vnd)) order by l.line_no)
               from dpg_txn.purchase_line l where l.purchase_id = o.id), '[]'::jsonb),
    'merchandiseVnd', o.merchandise_vnd, 'voucherVnd', o.voucher_vnd, 'netVnd', o.net_vnd,
    'fees', jsonb_build_object('state', o.fees_state), 'payableVnd', null,
    'createdAt', to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'revision', o.revision,
    'payment', o.payment_state, 'fulfilment', o.fulfilment_state, 'changeRequests', '[]'::jsonb,
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by e.id)
               from dpg_txn.event e where e.subject_kind = 'order' and e.subject_id = o.id and e.customer_visible), '[]'::jsonb))
  from dpg_txn.purchase o where o.id = p_order
$fn$;

create or replace function dpg_txn.rfq_view(p_rfq uuid) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object(
    'code', r.code, 'status', r.status, 'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'brand', l.brand, 'name', l.name,
                'finish', l.option_label, 'qty', l.qty, 'desiredUnitVnd', l.desired_unit_vnd)) order by l.line_no)
              from dpg_txn.rfq_line l where l.rfq_id = r.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by e.id)
              from dpg_txn.event e where e.subject_kind = 'rfq' and e.subject_id = r.id and e.customer_visible), '[]'::jsonb),
    'currentVersion', null)
  from dpg_txn.rfq r where r.id = p_rfq
$fn$;

create or replace function dpg_txn.rfq_read(p_token_hash bytea, p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; rid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  -- authority first; an unknown code, a foreign principal and a revoked grant are indistinguishable
  select r.id into rid from dpg_txn.rfq r where r.code = p_code and dpg_txn.grant_active(pid, 'rfq', r.id);
  if rid is null then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  return jsonb_build_object('ok', true, 'rfq', dpg_txn.rfq_view(rid));
end
$fn$;

create or replace function dpg_txn.admin_rfq_get(p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq;
begin
  select * into r from dpg_txn.rfq where code = p_code;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  return jsonb_build_object('ok', true, 'rfq', jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status, 'version', r.version,
    'contact', jsonb_build_object('name', r.contact_name, 'phone', r.contact_phone, 'email', r.contact_email, 'note', r.note),
    'createdAt', r.created_at, 'updatedAt', r.updated_at,
    'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'brand', l.brand, 'name', l.name, 'finish', l.option_label,
                'qty', l.qty, 'desiredUnitVnd', l.desired_unit_vnd)) order by l.line_no) from dpg_txn.rfq_line l where l.rfq_id = r.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'customerVisible', e.customer_visible, 'actor', e.actor, 'detail', e.detail, 'at', e.created_at) order by e.id)
                from dpg_txn.event e where e.subject_kind = 'rfq' and e.subject_id = r.id), '[]'::jsonb)));
end
$fn$;

drop function dpg_txn.admin_change_resolve(text, text, text, text, jsonb, integer, text);
drop function dpg_txn.admin_event_append(text, text, text, text, integer, text);
drop function dpg_txn.admin_rfq_external_acceptance(text, integer, jsonb, integer, text);
drop function dpg_txn.admin_rfq_withdraw_version(text, integer, text, integer, text);
drop function dpg_txn.admin_rfq_issue_version(text, jsonb, bigint, text, bigint, timestamptz, text, integer, text);
drop function dpg_txn.admin_order_record_fulfilment(text, text, text, integer, text);
drop function dpg_txn.admin_order_record_payment(text, text, bigint, text, integer, text);
drop function dpg_txn.admin_order_issue_instruction(text, integer, text);
drop function dpg_txn.admin_order_confirm_fees(text, bigint, integer, text);
drop function dpg_txn.admin_order_record_details(text, text, integer, text);
drop function dpg_txn.admin_order_add_note(text, text, integer, text);
drop function dpg_txn.admin_order_set_status(text, text, integer, text);
drop function dpg_txn.admin_order_get(text);
drop function dpg_txn.admin_order_list(text, integer, integer);
drop function dpg_txn.order_change_decision(bytea, text, text, text, text, text);
drop function dpg_txn.order_change_request(bytea, text, text, text, text, text);
drop function dpg_txn.rfq_adjust(bytea, text, text, text, text);
drop function dpg_txn.order_for_rfq(bytea, text);
drop function dpg_txn.quote_decide(bytea, text, text, integer, boolean);
drop function dpg_txn.change_request_view(uuid);
drop function dpg_txn.convert_quote(dpg_txn.rfq, dpg_txn.quote_version, text, jsonb, text);
drop function dpg_txn.quote_versions(uuid, boolean);
drop function dpg_txn.order_terms(uuid);
drop function dpg_txn.ledger_refusal(text);
drop function dpg_txn.ledger_commit(text, text, uuid, text, text, text, uuid, jsonb);
drop function dpg_txn.ledger_begin(text, uuid, text, text, text);
drop function dpg_txn.iso(timestamptz);

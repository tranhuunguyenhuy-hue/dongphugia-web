-- #704: forward-only corrections. Previous instructions are retained for audit and cannot settle a transfer.
alter table dpg_txn.payment_instruction
  add column order_revision integer,
  add column payable_vnd bigint,
  add constraint payment_instruction_terms_check check (
    (order_revision is null and payable_vnd is null)
    or (order_revision is not null and order_revision >= 1 and payable_vnd is not null and payable_vnd > 0)
  );
alter table dpg_txn.payment_record add column received_at timestamptz;

create function dpg_txn.environment() returns text
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select 'test'::text
$fn$;
revoke all on function dpg_txn.environment() from public;
grant execute on function dpg_txn.environment() to dpg_txn_intake;

create or replace function dpg_txn.trg_instruction_state() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' or new.id <> old.id or new.purchase_id <> old.purchase_id or new.method <> old.method or new.staff_ref <> old.staff_ref or new.created_at <> old.created_at or new.order_revision is distinct from old.order_revision or new.payable_vnd is distinct from old.payable_vnd or (old.state = 'voided' and new.state <> 'voided') then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'payment_instruction';
  end if;
  return new;
end
$fn$;

create or replace function dpg_txn.admin_order_get(p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase;
begin
  select * into o from dpg_txn.purchase where code = p_code;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id) || jsonb_build_object('version', o.version,
    'contact', jsonb_strip_nulls(jsonb_build_object('name', o.contact_name, 'phone', o.contact_phone, 'email', o.contact_email, 'address', o.delivery_address, 'note', o.note)),
    'transferInstruction', (select jsonb_build_object('id', i.id, 'issuedAt', dpg_txn.iso(i.created_at))
      from dpg_txn.payment_instruction i where i.purchase_id = o.id and i.state = 'open' and i.order_revision = o.revision),
    'updatedAt', dpg_txn.iso(o.updated_at),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', p.method, 'amountVnd', p.amount_vnd, 'proofRef', p.proof_ref, 'at', dpg_txn.iso(p.created_at), 'staff', p.staff_ref) order by p.created_at) from dpg_txn.payment_record p where p.purchase_id = o.id), '[]'::jsonb),
    'fulfilments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('state', f.state, 'note', f.note, 'at', dpg_txn.iso(f.created_at), 'staff', f.staff_ref)) order by f.id) from dpg_txn.fulfilment_event f where f.purchase_id = o.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', c.ref, 'kind', c.kind, 'state', c.state, 'message', c.message, 'createdAt', dpg_txn.iso(c.created_at),
                 'proposal', case when c.proposal is null then null else c.proposal || jsonb_build_object('termsDigest', c.proposal_digest) end)) order by c.created_at, c.ref) from dpg_txn.change_request c where c.purchase_id = o.id), '[]'::jsonb),
    'staffHistory', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('kind', e.kind, 'customerVisible', e.customer_visible, 'actor', e.actor, 'detail', e.detail, 'at', dpg_txn.iso(e.created_at))) order by e.id)
                from dpg_txn.event e where e.subject_kind = 'order' and e.subject_id = o.id), '[]'::jsonb)));
end
$fn$;

create or replace function dpg_txn.admin_order_set_status(p_code text, p_status text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; ok boolean;
begin
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  ok := (o.status = 'new' and p_status = 'processing') or (o.status = 'processing' and p_status = 'done');
  if ok is not true then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  update dpg_txn.purchase set status = p_status, version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'status_changed', true, p_status, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'status', p_status, 'version', o.version + 1);
end
$fn$;

create or replace function dpg_txn.admin_change_resolve(p_code text, p_ref text, p_resolution text, p_reason text, p_proposal jsonb, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; c dpg_txn.change_request; ids bigint[]; n_in integer; n_found integer; lines jsonb; merch bigint; net bigint; fstate text; fvnd bigint; prop jsonb; dig text; inst dpg_txn.payment_instruction;
begin
  if p_resolution is null or p_resolution not in ('reject', 'accept_cancel', 'propose') or char_length(coalesce(p_reason, '')) > 1000 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"resolution","code":"ENUM"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  select * into c from dpg_txn.change_request where purchase_id = o.id and ref = p_ref for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if c.state not in ('requested', 'proposed') then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;           -- a re-proposal replaces the previous proposal until the customer consents
  if p_resolution = 'reject' then
    update dpg_txn.change_request set state = 'rejected', staff_ref = left(p_staff, 64), resolved_at = clock_timestamp() where id = c.id;
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'change_rejected', true, nullif(btrim(coalesce(p_reason, '')), ''), 'staff', left(p_staff, 64));
  elsif p_resolution = 'accept_cancel' then
    -- D02-B: authorized staff assess the request and retain an internal decision reference.
    if c.kind <> 'cancel' or c.state <> 'requested' or o.status not in ('new', 'processing')
       or o.payment_state = 'recorded' or o.fulfilment_state <> 'not_started' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
    if nullif(btrim(p_reason), '') is null or nullif(btrim(p_staff), '') is null then
      return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"reason","code":"REQUIRED"}]}');
    end if;
    for inst in select * from dpg_txn.payment_instruction where purchase_id = o.id and state = 'open' loop
      update dpg_txn.payment_instruction set state = 'voided', voided_at = clock_timestamp() where id = inst.id;
      insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'payment_instruction_voided', true, 'staff', left(p_staff, 64));
    end loop;
    update dpg_txn.purchase set status = 'cancelled', payment_state = case when payment_state = 'awaiting' then 'not_requested' else payment_state end where id = o.id;
    update dpg_txn.change_request set state = 'cancel_accepted', staff_ref = left(p_staff, 64), resolved_at = clock_timestamp() where id = c.id;
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref)
      values ('order', o.id, 'change_cancel_accepted', true, 'staff', left(p_staff, 64));
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref)
      values ('order', o.id, 'internal_note', false, c.ref || ': ' || btrim(p_reason), 'staff', left(p_staff, 64));
  else
    if c.kind <> 'change' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
    if o.status not in ('new', 'processing') or o.fulfilment_state <> 'not_started' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
    if jsonb_typeof(p_proposal) is distinct from 'object' or jsonb_typeof(p_proposal -> 'lines') is distinct from 'array' or jsonb_array_length(p_proposal -> 'lines') not between 1 and 20 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"proposal","code":"REQUIRED"}]}'); end if;
    if exists (select 1 from jsonb_array_elements(p_proposal -> 'lines') e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'sku') is distinct from 'string' or (e ->> 'sku') !~ '^[1-9][0-9]{0,17}$'
          or jsonb_typeof(e -> 'qty') is distinct from 'number' or (e ->> 'qty') !~ '^[1-9][0-9]?$' or jsonb_typeof(e -> 'unitSellingVnd') is distinct from 'number' or (e ->> 'unitSellingVnd') !~ '^[1-9][0-9]{0,12}$') then
      return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"proposal","code":"TYPE"}]}'); end if;
    fstate := p_proposal #>> '{fees,state}'; fvnd := nullif(p_proposal #>> '{fees,vnd}', '')::bigint;
    if fstate is null or fstate not in ('none', 'pending', 'confirmed') or (fstate = 'confirmed' and fvnd is null) or (fstate <> 'confirmed' and fvnd is not null) then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"fees","code":"ENUM"}]}'); end if;
    select count(*), count(distinct (e ->> 'sku')::bigint) into n_in, n_found from jsonb_array_elements(p_proposal -> 'lines') e;
    if n_in <> n_found then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"proposal","code":"DUPLICATE"}]}'); end if;
    ids := array(select (e ->> 'sku')::bigint from jsonb_array_elements(p_proposal -> 'lines') e);
    select count(*) into n_found from dpg_catalog.public_option x where x.sku_id = any (ids) and x.market = 'VN';
    if n_found < n_in then return dpg_txn.err('PRODUCT_UNAVAILABLE'); end if;
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', x.sku_id::text, 'code', x.mfr_code, 'brand', x.brand, 'name', x.name, 'finish', nullif(btrim(coalesce(x.option_label, '')), ''),
             'qty', (e ->> 'qty')::integer, 'unitSellingVnd', (e ->> 'unitSellingVnd')::bigint)) order by x.sku_id), sum((e ->> 'qty')::bigint * (e ->> 'unitSellingVnd')::bigint)
      into lines, merch
      from jsonb_array_elements(p_proposal -> 'lines') e join (select y.* from dpg_catalog.public_option y where y.sku_id = any (ids) and y.market = 'VN') x on x.sku_id = (e ->> 'sku')::bigint;
    net := merch;                                                                                                                      -- the proposal carries explicit prices staff entered: no voucher, no recomputation, nothing invented
    prop := jsonb_build_object('lines', lines, 'merchandiseVnd', merch, 'voucherVnd', 0, 'discountVnd', 0, 'netVnd', net,
              'fees', jsonb_strip_nulls(jsonb_build_object('state', fstate, 'vnd', fvnd)), 'payableVnd', case when fstate = 'pending' then null else net + coalesce(fvnd, 0) end);
    dig := encode(sha256(convert_to('p1|' || (select string_agg((e ->> 'sku') || ':' || (e ->> 'qty') || ':' || (e ->> 'unitSellingVnd'), ',' order by (e ->> 'sku')::bigint) from jsonb_array_elements(lines) e)
              || '|' || merch::text || ':' || net::text || '|' || fstate || ':' || coalesce(fvnd::text, ''), 'UTF8')), 'hex');
    update dpg_txn.change_request set state = 'proposed', proposal = prop, proposal_digest = dig, staff_ref = left(p_staff, 64), resolved_at = null where id = c.id;
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'change_proposed', true, nullif(btrim(coalesce(p_reason, '')), ''), 'staff', left(p_staff, 64));
  end if;
  update dpg_txn.purchase set version = version + 1, updated_at = clock_timestamp() where id = o.id;
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'changeRequest', dpg_txn.change_request_view(c.id), 'version', o.version + 1);
end
$fn$;

create or replace function dpg_txn.admin_rfq_issue_version(p_code text, p_lines jsonb, p_discount_vnd bigint, p_fees_state text, p_fees_vnd bigint, p_expires_at timestamptz, p_terms text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq; ids bigint[]; n_in integer; n_found integer; sub bigint; v integer; vid uuid; prev dpg_txn.quote_version;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 20 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"RANGE"}]}'); end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'sku') is distinct from 'string' or (e ->> 'sku') !~ '^[1-9][0-9]{0,17}$'
        or jsonb_typeof(e -> 'qty') is distinct from 'number' or (e ->> 'qty') !~ '^[1-9][0-9]?$' or jsonb_typeof(e -> 'unitVnd') is distinct from 'number' or (e ->> 'unitVnd') !~ '^[1-9][0-9]{0,12}$') then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"TYPE"}]}'); end if;
  if p_discount_vnd is null or p_discount_vnd < 0 or p_fees_state is null or p_fees_state not in ('none', 'confirmed')                      -- a version with pending fees can never be issued (NC04)
     or (p_fees_state = 'none' and p_fees_vnd is not null) or (p_fees_state = 'confirmed' and (p_fees_vnd is null or p_fees_vnd < 0))
     or p_terms is null or char_length(btrim(p_terms)) not between 1 and 4000 then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"version","code":"RANGE"}]}'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if r.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if exists (select 1 from dpg_txn.quote_acceptance a where a.rfq_id = r.id) then return dpg_txn.err('RFQ_CLOSED'); end if;
  if p_expires_at is null or not isfinite(p_expires_at) or p_expires_at <= clock_timestamp() then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"expiresAt","code":"FUTURE_REQUIRED"}]}');
  end if;
  select count(*), count(distinct (e ->> 'sku')::bigint) into n_in, n_found from jsonb_array_elements(p_lines) e;
  if n_in <> n_found then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"DUPLICATE"}]}'); end if;
  ids := array(select (e ->> 'sku')::bigint from jsonb_array_elements(p_lines) e);
  select count(*) into n_found from dpg_catalog.public_option o where o.sku_id = any (ids) and o.market = 'VN';
  if n_found < n_in then return dpg_txn.err('PRODUCT_UNAVAILABLE'); end if;
  select sum((e ->> 'unitVnd')::bigint * (e ->> 'qty')::bigint) into sub from jsonb_array_elements(p_lines) e;
  if p_discount_vnd > sub then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"discountVnd","code":"RANGE"}]}'); end if;
  if p_expires_at <= clock_timestamp() then return dpg_txn.err('OFFER_EXPIRED'); end if;
  select coalesce(max(version), 0) + 1 into v from dpg_txn.quote_version where rfq_id = r.id;
  select * into prev from dpg_txn.quote_version where rfq_id = r.id and state = 'issued';
  if found then
    update dpg_txn.quote_version set state = 'replaced' where id = prev.id;                                                             -- replaced under the same RFQ lock: 0..1 accept-enabled version
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('rfq', r.id, 'quote_replaced', true, 'staff', left(p_staff, 64));
  end if;
  insert into dpg_txn.quote_version (rfq_id, version, discount_vnd, fees_state, fees_vnd, terms, expires_at, staff_ref)
    values (r.id, v, p_discount_vnd, p_fees_state, p_fees_vnd, btrim(p_terms), p_expires_at, left(p_staff, 64)) returning id into vid;
  insert into dpg_txn.quote_version_line (version_id, line_no, sku_id, brand, mfr_code, product_key, name, option_label, qty, unit_vnd)
    select vid, row_number() over (order by (e ->> 'sku')::bigint)::integer, o.sku_id, o.brand, o.mfr_code, o.product_key, o.name, nullif(btrim(coalesce(o.option_label, '')), ''), (e ->> 'qty')::integer, (e ->> 'unitVnd')::bigint
      from jsonb_array_elements(p_lines) e join (select x.* from dpg_catalog.public_option x where x.sku_id = any (ids) and x.market = 'VN') o on o.sku_id = (e ->> 'sku')::bigint;
  update dpg_txn.rfq set version = version + 1, updated_at = clock_timestamp() where id = r.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('rfq', r.id, 'quote_issued', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'version', v, 'rfqVersion', r.version + 1);
end
$fn$;

create or replace function dpg_txn.admin_order_issue_instruction(p_code text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; fee bigint; payable bigint;
begin
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.status = 'cancelled' then return dpg_txn.err('ORDER_CANCELLED'); end if;
  if o.fees_state not in ('confirmed') then return dpg_txn.err('COSTS_NOT_CONFIRMED'); end if;          -- "none" alone is not an explicit staff confirmation
  if o.delivery_address is null or char_length(btrim(o.delivery_address)) < 5 then return dpg_txn.err('FULFILMENT_DETAILS_INCOMPLETE'); end if;
  if o.payment_state <> 'not_requested' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  select fees_vnd into fee from dpg_txn.order_fee where purchase_id = o.id and revision = o.revision;
  payable := (dpg_txn.order_terms(o.id) ->> 'netVnd')::bigint + fee;
  if payable is null or payable <= 0 then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  insert into dpg_txn.payment_instruction (purchase_id, method, staff_ref, order_revision, payable_vnd)
    values (o.id, 'transfer', left(p_staff, 64), o.revision, payable);
  update dpg_txn.purchase set payment_state = 'awaiting', version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'payment_instruction_issued', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'version', o.version + 1);
end
$fn$;

create or replace function dpg_txn.admin_order_record_payment(p_code text, p_method text, p_amount_vnd bigint, p_proof_ref text, p_expected_version integer, p_staff text, p_instruction_id uuid, p_received_at timestamptz) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; inst dpg_txn.payment_instruction; fee bigint; payable bigint;
begin
  if p_method is null or p_method not in ('cod', 'transfer') or p_amount_vnd is null or p_amount_vnd < 1 or p_proof_ref is null or char_length(btrim(p_proof_ref)) not between 1 and 200 then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"payment","code":"REQUIRED"}]}'); end if;               -- proof before paid
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.status = 'cancelled' or o.payment_state = 'recorded' or (dpg_txn.order_view(o.id) ->> 'payableVnd')::bigint = 0 then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  if p_method = 'transfer' then
    select * into inst from dpg_txn.payment_instruction where purchase_id = o.id and state = 'open';
    if not found or o.payment_state <> 'awaiting' or o.fees_state <> 'confirmed' or inst.id is distinct from p_instruction_id
       or inst.order_revision is distinct from o.revision or p_received_at is null
       or p_received_at < date_trunc('milliseconds', inst.created_at) or p_received_at > clock_timestamp()
       then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
    select fees_vnd into fee from dpg_txn.order_fee where purchase_id = o.id and revision = o.revision;
    payable := (dpg_txn.order_terms(o.id) ->> 'netVnd')::bigint + fee;
    if payable is distinct from p_amount_vnd or inst.payable_vnd is distinct from payable then
      return dpg_txn.err('STATE_NOT_ALLOWED');
    end if;
  end if;
  insert into dpg_txn.payment_record (purchase_id, method, amount_vnd, proof_ref, instruction_id, staff_ref, received_at) values (o.id, p_method, p_amount_vnd, btrim(p_proof_ref), inst.id, left(p_staff, 64), case when p_method = 'transfer' then p_received_at end);
  update dpg_txn.purchase set payment_state = 'recorded', version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'payment_recorded', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'version', o.version + 1);
end
$fn$;

create or replace function dpg_txn.admin_order_record_payment(p_code text, p_method text, p_amount_vnd bigint, p_proof_ref text, p_expected_version integer, p_staff text) returns jsonb
  language sql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
  select dpg_txn.admin_order_record_payment(p_code, p_method, p_amount_vnd, p_proof_ref, p_expected_version, p_staff, null, null)
$fn$;

revoke all on function dpg_txn.admin_order_record_payment(text,text,bigint,text,integer,text,uuid,timestamptz) from public;
create function dpg_txn.admin_environment() returns text
  language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select dpg_txn.environment() from dpg_txn.gate where singleton and mode = 'v2'
$fn$;
revoke all on function dpg_txn.admin_environment() from public;
do $contract$
begin
  if exists (select 1 from dpg_control.target_contract where project_name = 'dongphugia-runtime' and production_data_allowed and production_writes_allowed)
    or (exists (select 1 from dpg_control.target_contract where environment = 'ci_synthetic') and exists (select 1 from pg_roles where rolname = 'dpg_admin_api')) then
    create or replace function dpg_txn.environment() returns text
      language sql stable set search_path = pg_catalog, pg_temp as $proof$
      select 'production'::text
    $proof$;
    grant execute on function dpg_txn.admin_environment(), dpg_txn.admin_order_record_payment(text,text,bigint,text,integer,text,uuid,timestamptz) to dpg_admin_api;
  else
    grant execute on function dpg_txn.admin_environment(), dpg_txn.admin_order_record_payment(text,text,bigint,text,integer,text,uuid,timestamptz) to dpg_admin_api_test;
  end if;
end
$contract$;

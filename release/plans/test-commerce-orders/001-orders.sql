-- test-commerce-orders step 1 (#704 slice 1, TEST only): retail ORDER snapshot, COM-03 submit, COM-05 private read, orders in the COM-06 recovery list.
-- Builds on the applied foundation plan (dpg_txn: principal, grants, ledger, events, rate buckets). Nothing legacy is read or written; the catalogue is read only
-- through dpg_catalog.public_option and dpg_catalog.read_public_option_extras (voucher rows), by an id ARRAY (the planner then pushes the filter into the view).
-- The order is an immutable snapshot (lines, unit prices, voucher once per eligible unit, totals); fees, payment and fulfilment are separate append-only states
-- that staff functions move in slice 2. No inventory, no price from the client, no payment instruction (payable is null while fees are pending).

alter table dpg_txn.access_grant drop constraint access_grant_subject_kind_check;
alter table dpg_txn.access_grant add constraint access_grant_subject_kind_check check (subject_kind in ('rfq', 'order'));
alter table dpg_txn.attempt drop constraint attempt_operation_check;
alter table dpg_txn.attempt add constraint attempt_operation_check check (operation in ('rfq.submit', 'order.submit'));
alter table dpg_txn.attempt drop constraint attempt_subject_kind_check;
alter table dpg_txn.attempt add constraint attempt_subject_kind_check check (subject_kind in ('rfq', 'order'));
alter table dpg_txn.event drop constraint event_subject_kind_check;
alter table dpg_txn.event add constraint event_subject_kind_check check (subject_kind in ('rfq', 'order'));

create table dpg_txn.purchase (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^DH-[0-9A-F]{10}$'),
  principal_id uuid not null references dpg_txn.principal (id),
  origin text not null check (origin in ('cart', 'buy_now')),
  status text not null default 'new' check (status in ('new', 'processing', 'done', 'cancelled')),
  version integer not null default 0 check (version >= 0),
  revision integer not null default 1 check (revision >= 1),
  fees_state text not null default 'pending' check (fees_state in ('pending', 'confirmed')),
  payment_state text not null default 'not_requested' check (payment_state in ('not_requested', 'awaiting', 'recorded')),
  fulfilment_state text not null default 'not_started' check (fulfilment_state in ('not_started', 'in_progress', 'completed')),
  contact_name text not null check (char_length(contact_name) between 2 and 120),
  contact_phone text not null check (contact_phone ~ '^(\+?84|0)[0-9]{9,10}$'),
  contact_email text check (contact_email is null or char_length(contact_email) between 3 and 200),
  delivery_address text not null check (char_length(delivery_address) between 5 and 300),
  note text check (note is null or char_length(note) <= 1500),
  terms_digest text not null check (terms_digest ~ '^[0-9a-f]{64}$'),
  merchandise_vnd bigint not null check (merchandise_vnd >= 0),
  voucher_vnd bigint not null check (voucher_vnd >= 0),
  net_vnd bigint not null check (net_vnd >= 0 and net_vnd = merchandise_vnd - voucher_vnd),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (voucher_vnd <= merchandise_vnd)
);
create index purchase_inbox_idx on dpg_txn.purchase (status, created_at desc, id);

create table dpg_txn.purchase_line (
  purchase_id uuid not null references dpg_txn.purchase (id),
  line_no integer not null check (line_no >= 1),
  sku_id bigint not null,
  brand text not null,
  mfr_code text not null,
  product_key text,
  name text not null,
  option_label text,
  qty integer not null check (qty between 1 and 99),
  unit_vnd bigint not null check (unit_vnd >= 1),
  list_vnd bigint check (list_vnd is null or list_vnd > unit_vnd),
  unit_voucher_vnd bigint not null default 0 check (unit_voucher_vnd >= 0 and unit_voucher_vnd < unit_vnd),
  primary key (purchase_id, line_no),
  unique (purchase_id, sku_id)
);

-- Snapshots never change: lines are append-only; the order identity and its money never change, only the staff-moved states do (slice 2).
create trigger purchase_line_immutable before update or delete on dpg_txn.purchase_line for each row execute function dpg_txn.trg_immutable();
create function dpg_txn.trg_purchase_identity() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' then raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'purchase'; end if;
  if new.id <> old.id or new.code <> old.code or new.principal_id <> old.principal_id or new.origin <> old.origin
     or new.contact_name <> old.contact_name or new.contact_phone <> old.contact_phone or new.contact_email is distinct from old.contact_email
     or new.delivery_address <> old.delivery_address or new.note is distinct from old.note or new.terms_digest <> old.terms_digest
     or new.merchandise_vnd <> old.merchandise_vnd or new.voucher_vnd <> old.voucher_vnd or new.net_vnd <> old.net_vnd or new.created_at <> old.created_at then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'purchase';
  end if;
  return new;
end
$fn$;
create trigger purchase_identity before update or delete on dpg_txn.purchase for each row execute function dpg_txn.trg_purchase_identity();
alter table dpg_txn.purchase enable row level security;
alter table dpg_txn.purchase_line enable row level security;
revoke all on dpg_txn.purchase, dpg_txn.purchase_line from public;

-- The order as the customer sees it: never contact values, never an internal note. Fees pending => payable is null (no instruction can exist).
create function dpg_txn.order_view(p_order uuid) returns jsonb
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

-- ------------------------------------------------------------------ COM-03 · submit retail order (SEQ-ORDER)
-- input: {"attemptId": str, "origin": "cart"|"buy_now", "contact": {name, phone, email?, address, note?}, "lines": [{"sku","qty"}], "expected": {"termsDigest": 64 hex}}
-- The server recomputes every price and voucher from the catalogue NOW; the client supplies none. A different reviewed-terms digest writes nothing (PRICE_CHANGED + fresh totals).
create function dpg_txn.order_submit(p_token_hash bytea, p_key text, p_ip_hash text, p_input jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare
  g text; pid uuid; kh bytea; att text; org text; contact jsonb; phone text; addr text; lines jsonb; ids bigint[]; n_in integer; n_dup integer; rh text;
  led dpg_txn.attempt; bound dpg_txn.attempt; oid uuid; ocode text; tries integer := 0; snap jsonb; exp text;
  n_found integer; n_buy integer; merch bigint; vouch bigint; fresh text; basis text;
begin
  select mode into g from dpg_txn.gate for share;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then return dpg_txn.err('INVALID_IDEMPOTENCY_KEY'); end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then return dpg_txn.err('INTERNAL_ERROR'); end if;
  if jsonb_typeof(p_input) <> 'object' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"body","code":"TYPE"}]}'); end if;
  att := p_input ->> 'attemptId';
  if att is null or att !~ '^[A-Za-z0-9._:-]{8,100}$' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"attemptId","code":"TYPE"}]}'); end if;
  org := p_input ->> 'origin';
  if org is null or org not in ('cart', 'buy_now') then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"origin","code":"ENUM"}]}'); end if;
  exp := p_input #>> '{expected,termsDigest}';
  if exp is null or exp !~ '^[0-9a-f]{64}$' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"expected","code":"REQUIRED"}]}'); end if;
  contact := p_input -> 'contact'; lines := p_input -> 'lines';
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then return dpg_txn.err('INVALID_ITEMS'); end if;
  if jsonb_array_length(lines) > 20 then return dpg_txn.err('INVALID_ITEMS', '{"limit":20}'); end if;   -- legacy compatibility profile: refuse the whole request, never split
  if jsonb_typeof(contact) is distinct from 'object' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"contact","code":"REQUIRED"}]}'); end if;
  phone := regexp_replace(coalesce(contact ->> 'phone', ''), '[ .()-]', '', 'g');
  addr := btrim(coalesce(contact ->> 'address', ''));
  if coalesce(contact ->> 'name', '') !~ '^.{2,120}$' or coalesce(contact ->> 'name', '') ~ '^\s+$' then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"name","code":"INVALID_NAME"}]}'); end if;
  if phone !~ '^(\+?84|0)[0-9]{9,10}$' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"phone","code":"INVALID_PHONE"}]}'); end if;
  if char_length(addr) not between 5 and 300 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"address","code":"RANGE"}]}'); end if;
  if coalesce(contact ->> 'email', '') <> '' and (contact ->> 'email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(contact ->> 'email') > 200) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"email","code":"INVALID_EMAIL"}]}'); end if;
  if char_length(coalesce(contact ->> 'note', '')) > 1500 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"note","code":"INVALID_NOTE"}]}'); end if;

  if exists (select 1 from jsonb_array_elements(lines) e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'sku') is distinct from 'string' or (e ->> 'sku') !~ '^[1-9][0-9]{0,17}$') then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"TYPE"}]}'); end if;
  if exists (select 1 from jsonb_array_elements(lines) e where jsonb_typeof(e -> 'qty') is distinct from 'number' or (e ->> 'qty') !~ '^[1-9][0-9]{0,8}$') then
    return dpg_txn.err('INVALID_QUANTITY'); end if;
  if exists (select 1 from jsonb_array_elements(lines) e where (e ->> 'qty')::bigint > 99) then return dpg_txn.err('INVALID_QUANTITY', '{"limit":99}'); end if;
  select count(*), count(*) - count(distinct sku_id) into n_in, n_dup from dpg_txn.parse_lines(lines);
  if n_dup > 0 then return dpg_txn.err('DUPLICATE_LINE'); end if;

  kh := sha256(convert_to(p_key, 'UTF8'));
  rh := encode(sha256(convert_to(jsonb_build_object('op', 'order.submit', 'attemptId', att, 'origin', org, 'expected', exp,
          'contact', jsonb_build_object('name', btrim(contact ->> 'name'), 'phone', phone, 'address', addr, 'email', nullif(btrim(coalesce(contact ->> 'email', '')), ''), 'note', nullif(btrim(coalesce(contact ->> 'note', '')), '')),
          'lines', (select jsonb_agg(jsonb_build_array(pl.sku_id, pl.qty) order by pl.sku_id) from dpg_txn.parse_lines(lines) pl))::text, 'UTF8')), 'hex');

  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:attempt:' || pid::text || ':order.submit:' || att, 0));
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:key:order.submit:' || encode(kh, 'hex'), 0));

  select * into led from dpg_txn.attempt a where a.operation = 'order.submit' and a.key_hash = kh;
  if found then
    if led.principal_id <> pid then return dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED'); end if;
    if not dpg_txn.grant_active(pid, led.subject_kind, led.subject_id) then return dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED'); end if;
    if led.request_hash <> rh then return dpg_txn.err('IDEMPOTENCY_KEY_REUSED'); end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'order', dpg_txn.order_view(led.subject_id), 'submittedLines', led.submitted_lines);
  end if;
  select * into bound from dpg_txn.attempt a where a.operation = 'order.submit' and a.principal_id = pid and a.attempt_id = att;
  if found then return dpg_txn.err('ATTEMPT_KEY_MISMATCH'); end if;

  -- NEW attempt: recompute from the catalogue NOW (price, voucher), by an id array so the planner pushes the filter into the view
  ids := array(select pl.sku_id from dpg_txn.parse_lines(lines) pl);
  create temporary table if not exists pg_temp.order_basis (sku_id bigint, qty integer, price bigint, list_price bigint, unit_voucher bigint, buyable boolean) on commit drop;
  truncate pg_temp.order_basis;
  insert into pg_temp.order_basis
    select pl.sku_id, pl.qty,
           case when o.price is not null and o.price > 0 and o.price = trunc(o.price) then o.price::bigint end,
           case when o.list_price is not null and o.list_price = trunc(o.list_price) then o.list_price::bigint end,
           0, (coalesce(o.can_buy, false) and o.price is not null and o.price > 0 and o.price = trunc(o.price))
      from dpg_txn.parse_lines(lines) pl
      join (select x.* from dpg_catalog.public_option x where x.sku_id = any (ids) and x.market = 'VN') o on o.sku_id = pl.sku_id;
  select count(*), count(*) filter (where buyable) into n_found, n_buy from pg_temp.order_basis;
  if n_found < n_in then return dpg_txn.err('PRODUCT_UNAVAILABLE'); end if;
  if n_buy = 0 then return dpg_txn.err('ITEMS_NOT_ORDERABLE'); end if;
  if n_buy < n_in then return dpg_txn.err('MIXED_SELECTION'); end if;
  -- the voucher: the ACTUAL amount of the catalogue voucher row, per unit, once per product (no stacking); positive and strictly below the unit price, else none (never invented)
  update pg_temp.order_basis b set unit_voucher = v.amount
    from (select ex.sku_id, min((ex.value)::bigint) as amount from dpg_catalog.read_public_option_extras(ids) ex where ex.kind = 'voucher' and ex.value ~ '^[1-9][0-9]{0,14}$' group by ex.sku_id) v
   where v.sku_id = b.sku_id and v.amount < b.price;
  select sum(price * qty), sum(unit_voucher * qty) into merch, vouch from pg_temp.order_basis;
  if vouch > merch then return dpg_txn.err('VOUCHER_EXCEEDS_ELIGIBLE_SUBTOTAL'); end if;   -- BA2: equal is allowed, one VND more is rejected, never clamped
  basis := 'v1|' || (select string_agg(sku_id::text || ':' || qty::text || ':' || price::text || ':' || unit_voucher::text, ',' order by sku_id) from pg_temp.order_basis)
           || '|' || merch::text || ':' || vouch::text || ':' || (merch - vouch)::text;
  fresh := encode(sha256(convert_to(basis, 'UTF8')), 'hex');
  if fresh <> exp then
    return dpg_txn.err('PRICE_CHANGED', jsonb_build_object('termsDigest', fresh, 'merchandiseVnd', merch, 'voucherVnd', vouch, 'netVnd', merch - vouch));
  end if;

  if not dpg_txn.rate_take('ip', p_ip_hash, interval '10 minutes', 8) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":600}'); end if;
  if not dpg_txn.rate_take('phone', encode(sha256(convert_to(phone, 'UTF8')), 'hex'), interval '1 hour', 5) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":3600}'); end if;

  loop
    ocode := 'DH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    insert into dpg_txn.purchase (code, principal_id, origin, contact_name, contact_phone, contact_email, delivery_address, note, terms_digest, merchandise_vnd, voucher_vnd, net_vnd)
      values (ocode, pid, org, btrim(contact ->> 'name'), phone, nullif(btrim(coalesce(contact ->> 'email', '')), ''), addr, nullif(btrim(coalesce(contact ->> 'note', '')), ''), fresh, merch, vouch, merch - vouch)
      on conflict (code) do nothing returning id into oid;
    exit when oid is not null;
    tries := tries + 1;
    if tries > 5 then return dpg_txn.err('INTERNAL_ERROR'); end if;
  end loop;
  insert into dpg_txn.purchase_line (purchase_id, line_no, sku_id, brand, mfr_code, product_key, name, option_label, qty, unit_vnd, list_vnd, unit_voucher_vnd)
    select oid, row_number() over (order by b.sku_id)::integer, b.sku_id, o.brand, o.mfr_code, o.product_key, o.name, nullif(btrim(coalesce(o.option_label, '')), ''), b.qty, b.price,
           case when b.list_price > b.price then b.list_price end, b.unit_voucher
      from pg_temp.order_basis b join (select x.* from dpg_catalog.public_option x where x.sku_id = any (ids) and x.market = 'VN') o on o.sku_id = b.sku_id;
  snap := (select jsonb_agg(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'qty', l.qty) order by l.line_no) from dpg_txn.purchase_line l where l.purchase_id = oid);
  insert into dpg_txn.access_grant (principal_id, subject_kind, subject_id) values (pid, 'order', oid);
  insert into dpg_txn.attempt (operation, key_hash, principal_id, attempt_id, origin, request_hash, subject_kind, subject_id, submitted_lines)
    values ('order.submit', kh, pid, att, org, rh, 'order', oid, snap);
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('order', oid, 'submitted', true, 'customer');
  return jsonb_build_object('ok', true, 'replayed', false, 'order', dpg_txn.order_view(oid), 'submittedLines', snap);
end
$fn$;

-- ------------------------------------------------------------------ COM-05 · customer read of an order (grant first; one generic denial)
create function dpg_txn.order_read(p_token_hash bytea, p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; oid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_code is null or p_code !~ '^DH-[0-9A-F]{10}$' then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  select o.id into oid from dpg_txn.purchase o where o.code = p_code and dpg_txn.grant_active(pid, 'order', o.id);
  if oid is null then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(oid));
end
$fn$;

-- ------------------------------------------------------------------ COM-06 · recovery list now covers RFQs AND orders (own principal, CURRENTLY active grants only)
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

revoke all on function dpg_txn.order_view(uuid), dpg_txn.order_submit(bytea, text, text, jsonb), dpg_txn.order_read(bytea, text), dpg_txn.trg_purchase_identity() from public;
grant execute on function dpg_txn.order_submit(bytea, text, text, jsonb), dpg_txn.order_read(bytea, text) to dpg_txn_intake;

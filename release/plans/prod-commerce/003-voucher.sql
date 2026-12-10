-- Expand the existing per-unit invariant to include an exact match (BA2).
alter table dpg_txn.purchase_line
  add constraint purchase_line_unit_voucher_in_bounds check (unit_voucher_vnd >= 0 and unit_voucher_vnd <= unit_vnd);
alter table dpg_txn.purchase_line drop constraint purchase_line_check1;

create or replace function dpg_txn.order_submit(p_token_hash bytea, p_key text, p_ip_hash text, p_input jsonb) returns jsonb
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
  -- the voucher: the ACTUAL amount of the catalogue voucher row, per unit, once per product (no stacking); positive and at most the unit price, else none (never invented)
  update pg_temp.order_basis b set unit_voucher = v.amount
    from (select ex.sku_id, min((ex.value)::bigint) as amount from dpg_catalog.read_public_option_extras(ids) ex where ex.kind = 'voucher' and ex.value ~ '^[1-9][0-9]{0,14}$' group by ex.sku_id) v
   where v.sku_id = b.sku_id and v.amount <= b.price;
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

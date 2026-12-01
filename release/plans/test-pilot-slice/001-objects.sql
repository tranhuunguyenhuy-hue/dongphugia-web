-- test-pilot-slice step 1 (S3 candidate): pilot-owned tables and API functions inside the private namespace dpg_pilot ONLY.
-- Synthetic model of the DPG-43 catalogue (CAT) and commerce (COM) contracts. No existing object is read or changed.
-- Tables have NO grant: pilot roles reach data only through the reviewed functions (SECURITY DEFINER, pinned search_path,
-- static SQL on schema-qualified pilot objects, no PUBLIC execute). Every object is registered in dpg_pilot.pilot_object.

create table dpg_pilot.p_brand (id bigint primary key, code text not null unique, name text not null);
create table dpg_pilot.p_product (
  id bigint primary key, brand_id bigint not null references dpg_pilot.p_brand (id), slug text not null unique, name text not null,
  is_public boolean not null, discoverable boolean not null, indexable boolean not null, rule_ref text, unique (id, brand_id));
create table dpg_pilot.p_sku (
  id bigint primary key, product_id bigint not null, brand_id bigint not null, code text not null,
  is_public boolean not null, sellable boolean not null, sale_unit_verified boolean not null, rfq_ok boolean not null,
  price_state text not null check (price_state in ('usable', 'unpriced', 'exception')), price_vnd bigint,
  check ((price_state = 'usable') = (price_vnd is not null and price_vnd > 0)),
  constraint p_sku_product_brand_fk foreign key (product_id, brand_id) references dpg_pilot.p_product (id, brand_id),
  constraint p_sku_brand_code_uq unique (brand_id, code));
create table dpg_pilot.p_attr (
  id bigint primary key, product_id bigint not null references dpg_pilot.p_product (id), sku_id bigint references dpg_pilot.p_sku (id),
  facet text not null, option text not null,
  status text not null check (status in ('verified', 'unknown', 'not_applicable', 'candidate', 'conflict', 'invalid', 'unparsed')));
create unique index p_attr_uq on dpg_pilot.p_attr (product_id, coalesce(sku_id, 0), facet, option);
create index p_sku_product_idx on dpg_pilot.p_sku (product_id);
create index p_sku_code_idx on dpg_pilot.p_sku (lower(code) text_pattern_ops);
create index p_product_brand_idx on dpg_pilot.p_product (brand_id);
create index p_attr_sku_idx on dpg_pilot.p_attr (sku_id, facet) where sku_id is not null;
create index p_attr_product_idx on dpg_pilot.p_attr (product_id, facet) where sku_id is null;
create table dpg_pilot.p_src_record (
  src_id bigint primary key, src_brand text not null, src_code text not null, src_price_text text, src_state text not null);
create table dpg_pilot.p_map (
  src_id bigint primary key references dpg_pilot.p_src_record (src_id), sku_id bigint references dpg_pilot.p_sku (id), class text not null,
  reason text);

create table dpg_pilot.p_principal (id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('guest', 'customer', 'staff')), created_at timestamptz not null default now());
create table dpg_pilot.p_grant (
  principal_id uuid not null references dpg_pilot.p_principal (id), subject_kind text not null check (subject_kind in ('order', 'rfq')),
  subject_id uuid not null, active boolean not null default true, primary key (principal_id, subject_kind, subject_id));
create table dpg_pilot.p_order (
  id uuid primary key default gen_random_uuid(), principal_id uuid not null references dpg_pilot.p_principal (id), idem_key text not null,
  request_digest text not null, terms_digest text not null, source text not null check (source in ('retail', 'quote')),
  source_rfq uuid, status text not null default 'placed', lines jsonb not null, subtotal_vnd bigint not null, voucher_vnd bigint not null default 0,
  fee_state text not null default 'pending' check (fee_state in ('pending', 'confirmed')), fee_vnd bigint, payable_vnd bigint,
  created_at timestamptz not null default now(), unique (principal_id, idem_key),
  check ((fee_state = 'pending') = (payable_vnd is null)));
create unique index p_order_one_per_rfq on dpg_pilot.p_order (source_rfq) where source_rfq is not null;
create table dpg_pilot.p_rfq (
  id uuid primary key default gen_random_uuid(), principal_id uuid not null references dpg_pilot.p_principal (id), idem_key text not null,
  request_digest text not null, status text not null default 'open' check (status in ('open', 'converted', 'closed')), lines jsonb not null,
  converted_order uuid references dpg_pilot.p_order (id), created_at timestamptz not null default now(), unique (principal_id, idem_key));
create table dpg_pilot.p_quote (
  rfq_id uuid not null references dpg_pilot.p_rfq (id), version integer not null,
  status text not null check (status in ('issued', 'superseded', 'withdrawn', 'accepted', 'declined')), terms jsonb not null,
  terms_digest text not null, primary key (rfq_id, version));
create table dpg_pilot.p_history (
  id uuid primary key default gen_random_uuid(), subject_kind text not null, subject_id uuid not null, kind text not null, body text,
  internal boolean not null default false, at timestamptz not null default clock_timestamp());
-- evidence of the verification steps: one row per case, expected vs actual, pass flag (read back by an approved read-only check)
create table dpg_pilot.p_case_result (case_id text primary key, expected text not null, actual text, pass boolean not null, recorded_at timestamptz not null default clock_timestamp());
create function dpg_pilot.p_rec(p_case text, p_expected text, p_actual text) returns void language sql volatile set search_path = pg_catalog, pg_temp as $fn$
  insert into dpg_pilot.p_case_result (case_id, expected, actual, pass) values (p_case, p_expected, p_actual, p_expected is not distinct from p_actual)
  on conflict (case_id) do update set expected = excluded.expected, actual = excluded.actual, pass = excluded.pass, recorded_at = excluded.recorded_at
$fn$;

-- append-only history, immutable order snapshot (CM-09, CM-16)
create function dpg_pilot.p_trg_append_only() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  raise exception using message = 'P_APPEND_ONLY';
end
$fn$;
create trigger p_history_append_only before update or delete on dpg_pilot.p_history for each row execute function dpg_pilot.p_trg_append_only();
create function dpg_pilot.p_trg_order_snapshot() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if new.lines is distinct from old.lines or new.subtotal_vnd is distinct from old.subtotal_vnd or new.voucher_vnd is distinct from old.voucher_vnd
     or new.terms_digest is distinct from old.terms_digest or new.request_digest is distinct from old.request_digest or new.principal_id is distinct from old.principal_id
     or new.source is distinct from old.source or new.source_rfq is distinct from old.source_rfq then
    raise exception using message = 'P_SNAPSHOT_IMMUTABLE';
  end if;
  if old.fee_state = 'confirmed' and new.fee_state is distinct from old.fee_state then
    raise exception using message = 'P_FEES_ALREADY_CONFIRMED';
  end if;
  return new;
end
$fn$;
create trigger p_order_snapshot before update on dpg_pilot.p_order for each row execute function dpg_pilot.p_trg_order_snapshot();

-- ---------------------------------------------------------------- catalogue (CAT-01..04, CI-01..CI-16)
create view dpg_pilot.p_visible_sku as
  select s.id as sku_id, s.product_id, p.brand_id, p.discoverable
  from dpg_pilot.p_sku s join dpg_pilot.p_product p on p.id = s.product_id
  where s.is_public and p.is_public and (p.discoverable or p.rule_ref is not null);
create view dpg_pilot.p_eligible_sku as
  select sku_id, product_id, brand_id from dpg_pilot.p_visible_sku where discoverable;
create view dpg_pilot.p_sku_eff as
  select s.id as sku_id, a.facet, a.option from dpg_pilot.p_sku s join dpg_pilot.p_attr a on a.sku_id = s.id and a.status = 'verified'
  union all
  select s.id, a.facet, a.option from dpg_pilot.p_sku s join dpg_pilot.p_attr a on a.product_id = s.product_id and a.sku_id is null and a.status = 'verified'
  where not exists (select 1 from dpg_pilot.p_attr o where o.sku_id = s.id and o.facet = a.facet);

create function dpg_pilot.p_sku_matches(p_sku bigint, p_filters jsonb, p_skip text) returns boolean language sql stable
  set search_path = pg_catalog, pg_temp as $fn$
  select coalesce((select bool_and(exists (select 1 from dpg_pilot.p_sku_eff e
                     where e.sku_id = p_sku and e.facet = f.key and e.option in (select jsonb_array_elements_text(f.value))))
                   from jsonb_each(coalesce(p_filters -> 'facets', '{}'::jsonb)) f where f.key is distinct from p_skip), true)
    and exists (select 1 from dpg_pilot.p_sku s where s.id = p_sku
                and (p_filters ->> 'price_min' is null or (s.price_state = 'usable' and s.price_vnd >= (p_filters ->> 'price_min')::bigint))
                and (p_filters ->> 'price_max' is null or (s.price_state = 'usable' and s.price_vnd <= (p_filters ->> 'price_max')::bigint)))
$fn$;

create function dpg_pilot.p_list_products(p_filters jsonb, p_limit integer, p_offset integer)
  returns table (product_id bigint, slug text, rep_sku text, min_price_vnd bigint, total_products bigint, page_state text)
  language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  with m as (
    select e.product_id, e.sku_id from dpg_pilot.p_eligible_sku e join dpg_pilot.p_brand b on b.id = e.brand_id
    where dpg_pilot.p_sku_matches(e.sku_id, p_filters, null)
      and (p_filters -> 'brands' is null or b.code in (select jsonb_array_elements_text(p_filters -> 'brands')))
  ), rep as (
    select distinct on (m.product_id) m.product_id, s.code, s.price_vnd, s.price_state
    from m join dpg_pilot.p_sku s on s.id = m.sku_id
    order by m.product_id, (s.price_state = 'usable') desc, s.price_vnd asc nulls last, s.code collate "C" asc
  ), pm as (
    select m.product_id, min(s.price_vnd) filter (where s.price_state = 'usable') as pmin
    from m join dpg_pilot.p_sku s on s.id = m.sku_id group by m.product_id
  ), ranked as (
    select r.product_id, r.code as rep_code, pm.pmin, p.slug, count(*) over () as total,
           row_number() over (order by pm.pmin asc nulls last, p.slug collate "C" asc) as rn
    from rep r join pm on pm.product_id = r.product_id join dpg_pilot.p_product p on p.id = r.product_id
  )
  select product_id, slug, rep_code, pmin, total,
         case when total = 0 then 'empty' when p_offset >= total then 'beyond_last' else 'ok' end
  from ranked where rn > p_offset and rn <= p_offset + p_limit
  union all
  select null::bigint, null, null, null, 0::bigint, 'empty' where not exists (select 1 from ranked)
  union all
  select null::bigint, null, null, null, (select max(total) from ranked), 'beyond_last'
    where exists (select 1 from ranked) and p_offset >= (select max(total) from ranked)
$fn$;

create function dpg_pilot.p_facet_counts(p_filters jsonb)
  returns table (facet text, option text, n bigint) language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  with sel as (
    select f.key as facet, array(select jsonb_array_elements_text(f.value)) as opts from jsonb_each(coalesce(p_filters -> 'facets', '{}'::jsonb)) f
  ), base as (
    select e.sku_id, e.product_id from dpg_pilot.p_eligible_sku e join dpg_pilot.p_brand b on b.id = e.brand_id join dpg_pilot.p_sku s on s.id = e.sku_id
    where (p_filters -> 'brands' is null or b.code in (select jsonb_array_elements_text(p_filters -> 'brands')))
      and (p_filters ->> 'price_min' is null or (s.price_state = 'usable' and s.price_vnd >= (p_filters ->> 'price_min')::bigint))
      and (p_filters ->> 'price_max' is null or (s.price_state = 'usable' and s.price_vnd <= (p_filters ->> 'price_max')::bigint))
  ), eff as (
    select x.sku_id, x.facet, x.option from dpg_pilot.p_sku_eff x join base on base.sku_id = x.sku_id
  ), sat as (
    select eff.sku_id, eff.facet from eff join sel on sel.facet = eff.facet and eff.option = any (sel.opts) group by eff.sku_id, eff.facet
  ), satn as (
    select sku_id, count(*) as k from sat group by sku_id
  ), m as (
    select count(*) as m from sel
  ), counts as (
    -- contextual (CI-08): a SKU counts for facet F when it satisfies every selection EXCEPT F's own: (satisfied - own) = (selected - own)
    select eff.facet, eff.option, count(distinct base.product_id) as n
    from eff join base on base.sku_id = eff.sku_id left join satn on satn.sku_id = eff.sku_id
    where coalesce(satn.k, 0) - (case when exists (select 1 from sat where sat.sku_id = eff.sku_id and sat.facet = eff.facet) then 1 else 0 end)
          = (select m from m) - (case when exists (select 1 from sel where sel.facet = eff.facet) then 1 else 0 end)
    group by eff.facet, eff.option
  )
  select facet, option, n from counts where facet in (select facet from counts group by facet having count(*) > 1)
$fn$;

create function dpg_pilot.p_search(p_q text)
  returns table (match_kind text, brand_code text, sku_code text, product_slug text) language sql stable security definer
  set search_path = pg_catalog, pg_temp as $fn$
  select * from (
    select case when s.code = btrim(p_q) then 'exact' when lower(s.code) = lower(btrim(p_q)) then 'normalized' else 'prefix' end as match_kind,
           b.code as brand_code, s.code as sku_code, p.slug as product_slug
    from dpg_pilot.p_eligible_sku e join dpg_pilot.p_sku s on s.id = e.sku_id join dpg_pilot.p_product p on p.id = e.product_id
    join dpg_pilot.p_brand b on b.id = p.brand_id
    where btrim(p_q) <> '' and lower(s.code) like lower(replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_')) || '%'
  ) x order by match_kind collate "C", brand_code collate "C", sku_code collate "C"
$fn$;

create function dpg_pilot.p_pdp(p_slug text, p_sku text) returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  with pr as (
    select p.* from dpg_pilot.p_product p where p.slug = p_slug and p.is_public and (p.discoverable or p.rule_ref is not null)
  ), sk as (
    select s.* from dpg_pilot.p_sku s join pr on pr.id = s.product_id where s.is_public and (p_sku is null or s.code = p_sku)
  )
  select case
    when not exists (select 1 from pr) then null
    when p_sku is not null and not exists (select 1 from sk) then null
    when p_sku is null and (select count(*) from sk) > 1 then jsonb_build_object('slug', p_slug, 'selectionRequired', true, 'skus', (select jsonb_agg(code order by code) from sk))
    when not exists (select 1 from sk) then null
    else (select jsonb_build_object('slug', p_slug, 'sku', code, 'selectionRequired', false,
            'price', case when price_state = 'usable' then price_vnd end, 'priceState', price_state,
            'buy', (price_state = 'usable' and sellable and sale_unit_verified), 'rfq', rfq_ok) from sk order by code limit 1)
  end
$fn$;

create function dpg_pilot.p_reconcile() returns table (class text, n bigint) language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select class, count(*) from dpg_pilot.p_map group by class order by class
$fn$;

-- ---------------------------------------------------------------- commerce (COM-01..09, CM-01..CM-17)
create function dpg_pilot.p_buy_ok(p_sku bigint) returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select exists (select 1 from dpg_pilot.p_sku s join dpg_pilot.p_visible_sku v on v.sku_id = s.id
                 where s.id = p_sku and s.price_state = 'usable' and s.sellable and s.sale_unit_verified)
$fn$;
create function dpg_pilot.p_rfq_ok(p_sku bigint) returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select exists (select 1 from dpg_pilot.p_sku s join dpg_pilot.p_visible_sku v on v.sku_id = s.id where s.id = p_sku and s.rfq_ok)
$fn$;

-- lines: [{"sku":"A-100","brand":"PBA","qty":2}]; exact (brand, sku code, qty); duplicates rejected, never merged (CM-01)
create function dpg_pilot.p_resolve_lines(p_lines jsonb)
  returns table (sku_id bigint, brand_code text, sku_code text, qty integer, unit_vnd bigint, buy_ok boolean, rfq_ok boolean)
  language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select s.id, l.brand, l.sku, l.qty, case when s.price_state = 'usable' then s.price_vnd end, dpg_pilot.p_buy_ok(s.id), dpg_pilot.p_rfq_ok(s.id)
  from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer)
  join dpg_pilot.p_brand b on b.code = l.brand
  join dpg_pilot.p_sku s on s.brand_id = b.id and s.code = l.sku
$fn$;

create function dpg_pilot.p_request_digest(p_lines jsonb, p_voucher bigint, p_stacks boolean) returns text language sql immutable
  set search_path = pg_catalog, pg_temp as $fn$
  select md5(jsonb_build_object('lines', coalesce((select jsonb_agg(jsonb_build_array(l.brand, l.sku, l.qty) order by l.brand collate "C", l.sku collate "C")
                                                    from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer)), '[]'::jsonb),
                                'voucher', coalesce(p_voucher, 0), 'stacks', coalesce(p_stacks, false))::text)
$fn$;

create function dpg_pilot.p_cart_check(p_lines jsonb, p_voucher bigint, p_stacks boolean) returns jsonb language plpgsql stable security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare n_in integer; n_unk integer; n_amb integer; n_buy integer; n_rfq integer; sub bigint; tj jsonb; d text;
begin
  select count(*) into n_in from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer);
  if n_in = 0 or exists (select 1 from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer) where l.brand is null or l.sku is null or l.qty is null or l.qty < 1) then
    return jsonb_build_object('ok', false, 'error', 'P_LINE_INVALID');
  end if;
  if (select count(*) from (select distinct l.brand, l.sku from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer)) x) <> n_in then
    return jsonb_build_object('ok', false, 'error', 'P_DUPLICATE_LINE');
  end if;
  -- every line must resolve to EXACTLY ONE SKU: an ambiguous line can never compensate for an unknown one
  select count(*) filter (where k.c = 0), count(*) filter (where k.c > 1) into n_unk, n_amb
    from (select (select count(*) from dpg_pilot.p_resolve_lines(p_lines) r where r.brand_code = l.brand and r.sku_code = l.sku) as c
          from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer)) k;
  if n_amb > 0 then return jsonb_build_object('ok', false, 'error', 'P_LINE_AMBIGUOUS'); end if;
  if n_unk > 0 then return jsonb_build_object('ok', false, 'error', 'P_LINE_INVALID'); end if;
  select count(*) filter (where buy_ok), count(*) filter (where rfq_ok), coalesce(sum(unit_vnd * qty) filter (where buy_ok), 0)
    into n_buy, n_rfq, sub from dpg_pilot.p_resolve_lines(p_lines);
  select jsonb_agg(jsonb_build_array(brand_code, sku_code, sku_id, qty, unit_vnd) order by brand_code collate "C", sku_code collate "C") into tj from dpg_pilot.p_resolve_lines(p_lines);
  d := md5(jsonb_build_object('lines', tj, 'voucher', coalesce(p_voucher, 0), 'stacks', coalesce(p_stacks, false))::text);
  return jsonb_build_object('ok', true, 'lines', n_in, 'buyEligible', n_buy = n_in, 'rfqEligible', n_rfq = n_in,
    'mixed', (n_buy < n_in and n_buy > 0) or (n_buy < n_in and n_rfq = n_in and n_buy > 0), 'subtotalVnd', case when n_buy = n_in then sub end,
    'termsDigest', d, 'submitOrder', n_buy = n_in, 'submitRfq', n_rfq = n_in);
end
$fn$;

create function dpg_pilot.p_session() returns uuid language sql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
  insert into dpg_pilot.p_principal (kind) values ('guest') returning id
$fn$;
create function dpg_pilot.p_new_principal(p_kind text) returns uuid language sql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
  insert into dpg_pilot.p_principal (kind) values (p_kind) returning id
$fn$;

-- COM-03 submit order: idempotent per (principal, key); server-authoritative price; stale expectation writes nothing
create function dpg_pilot.p_submit_order(a_principal uuid, p_key text, p_lines jsonb, p_expected text, p_voucher bigint, p_stacks boolean)
  returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare rd text; ex dpg_pilot.p_order; chk jsonb; sub bigint; oid uuid; snap jsonb; v bigint;
begin
  if not exists (select 1 from dpg_pilot.p_principal where id = a_principal) then raise exception using message = 'P_NOT_FOUND'; end if;
  if p_key is null or length(p_key) < 8 then raise exception using message = 'P_KEY_INVALID'; end if;
  rd := dpg_pilot.p_request_digest(p_lines, p_voucher, p_stacks);
  select * into ex from dpg_pilot.p_order where principal_id = a_principal and idem_key = p_key;
  if found then
    if ex.request_digest <> rd then raise exception using message = 'P_IDEMPOTENCY_KEY_REUSED'; end if;
    return jsonb_build_object('orderId', ex.id, 'replay', true);
  end if;
  chk := dpg_pilot.p_cart_check(p_lines, p_voucher, p_stacks);
  if not (chk ->> 'ok')::boolean then raise exception using message = chk ->> 'error'; end if;
  if (chk ->> 'mixed')::boolean then raise exception using message = 'P_MIXED_SELECTION'; end if;
  if not (chk ->> 'submitOrder')::boolean then raise exception using message = 'P_NOT_BUYABLE'; end if;
  if p_expected is distinct from chk ->> 'termsDigest' then
    raise exception using message = 'P_PRICE_CHANGED', detail = chk ->> 'termsDigest';
  end if;
  sub := (chk ->> 'subtotalVnd')::bigint; v := coalesce(p_voucher, 0);
  if v < 0 or v > sub then raise exception using message = 'P_VOUCHER_EXCEEDS_ELIGIBLE_SUBTOTAL'; end if;
  select jsonb_agg(jsonb_build_object('brand', brand_code, 'sku', sku_code, 'qty', qty, 'unitVnd', unit_vnd) order by brand_code collate "C", sku_code collate "C") into snap
    from dpg_pilot.p_resolve_lines(p_lines);
  insert into dpg_pilot.p_order (principal_id, idem_key, request_digest, terms_digest, source, lines, subtotal_vnd, voucher_vnd)
    values (a_principal, p_key, rd, chk ->> 'termsDigest', 'retail', snap, sub, v)
    on conflict (principal_id, idem_key) do nothing returning id into oid;
  if oid is null then
    select * into ex from dpg_pilot.p_order where principal_id = a_principal and idem_key = p_key;
    if ex.request_digest <> rd then raise exception using message = 'P_IDEMPOTENCY_KEY_REUSED'; end if;
    return jsonb_build_object('orderId', ex.id, 'replay', true);
  end if;
  insert into dpg_pilot.p_grant (principal_id, subject_kind, subject_id) values (a_principal, 'order', oid);
  insert into dpg_pilot.p_history (subject_kind, subject_id, kind, body) values ('order', oid, 'placed', 'order placed');
  return jsonb_build_object('orderId', oid, 'replay', false, 'payableVnd', null);
end
$fn$;

create function dpg_pilot.p_submit_rfq(a_principal uuid, p_key text, p_lines jsonb) returns jsonb language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare rd text; ex dpg_pilot.p_rfq; n_in integer; n_unk integer; n_amb integer; rid uuid; snap jsonb;
begin
  if not exists (select 1 from dpg_pilot.p_principal where id = a_principal) then raise exception using message = 'P_NOT_FOUND'; end if;
  if p_key is null or length(p_key) < 8 then raise exception using message = 'P_KEY_INVALID'; end if;
  rd := dpg_pilot.p_request_digest(p_lines, 0, false);
  select * into ex from dpg_pilot.p_rfq where principal_id = a_principal and idem_key = p_key;
  if found then
    if ex.request_digest <> rd then raise exception using message = 'P_IDEMPOTENCY_KEY_REUSED'; end if;
    return jsonb_build_object('rfqId', ex.id, 'replay', true);
  end if;
  select count(*) into n_in from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer);
  if n_in = 0 or exists (select 1 from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer) where l.brand is null or l.sku is null or l.qty is null or l.qty < 1) then
    raise exception using message = 'P_LINE_INVALID';
  end if;
  if (select count(*) from (select distinct l.brand, l.sku from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer)) x) <> n_in then
    raise exception using message = 'P_DUPLICATE_LINE';
  end if;
  select count(*) filter (where k.c = 0), count(*) filter (where k.c > 1) into n_unk, n_amb
    from (select (select count(*) from dpg_pilot.p_resolve_lines(p_lines) r where r.brand_code = l.brand and r.sku_code = l.sku) as c
          from jsonb_to_recordset(p_lines) as l (brand text, sku text, qty integer)) k;
  if n_amb > 0 then raise exception using message = 'P_LINE_AMBIGUOUS'; end if;
  if n_unk > 0 or exists (select 1 from dpg_pilot.p_resolve_lines(p_lines) r where not r.rfq_ok) then raise exception using message = 'P_LINE_INVALID'; end if;
  select jsonb_agg(jsonb_build_object('brand', brand_code, 'sku', sku_code, 'qty', qty) order by brand_code collate "C", sku_code collate "C") into snap from dpg_pilot.p_resolve_lines(p_lines);
  insert into dpg_pilot.p_rfq (principal_id, idem_key, request_digest, lines) values (a_principal, p_key, rd, snap)
    on conflict (principal_id, idem_key) do nothing returning id into rid;
  if rid is null then
    -- a concurrent request with the same key won: the SAME payload is a replay, a DIFFERENT payload is a conflict (never success for the wrong request)
    select * into ex from dpg_pilot.p_rfq where principal_id = a_principal and idem_key = p_key;
    if ex.request_digest <> rd then raise exception using message = 'P_IDEMPOTENCY_KEY_REUSED'; end if;
    return jsonb_build_object('rfqId', ex.id, 'replay', true);
  end if;
  insert into dpg_pilot.p_grant (principal_id, subject_kind, subject_id) values (a_principal, 'rfq', rid);
  insert into dpg_pilot.p_history (subject_kind, subject_id, kind, body) values ('rfq', rid, 'submitted', 'rfq submitted');
  return jsonb_build_object('rfqId', rid, 'replay', false);
end
$fn$;

-- ADM-COM-05: staff issues a quote version (negotiated unit prices per exact line); the previous issued version is superseded
create function dpg_pilot.p_issue_quote(p_staff uuid, a_rfq uuid, p_unit_prices jsonb) returns integer language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_pilot.p_rfq; ver integer; terms jsonb; np integer; nd integer; nbad integer; nx integer;
begin
  if not exists (select 1 from dpg_pilot.p_principal where id = p_staff and kind = 'staff') then raise exception using message = 'P_NOT_FOUND'; end if;
  select * into r from dpg_pilot.p_rfq where id = a_rfq for update;
  if not found or r.status <> 'open' then raise exception using message = 'P_NOT_FOUND'; end if;
  -- validate BEFORE any write: array of objects, every row has brand + sku + a positive price, no duplicate key, and the key set equals the RFQ line key set (1:1)
  if p_unit_prices is null or jsonb_typeof(p_unit_prices) <> 'array' or exists (select 1 from jsonb_array_elements(p_unit_prices) e where jsonb_typeof(e) <> 'object') then
    raise exception using message = 'P_QUOTE_TERMS_INVALID';
  end if;
  select count(*), count(distinct (u.brand, u.sku)), count(*) filter (where u.brand is null or u.sku is null or u.unit_vnd is null or u.unit_vnd <= 0)
    into np, nd, nbad from jsonb_to_recordset(p_unit_prices) as u (brand text, sku text, unit_vnd bigint);
  if np = 0 or np <> nd or nbad > 0 then raise exception using message = 'P_QUOTE_TERMS_INVALID'; end if;
  select count(*) into nx from jsonb_to_recordset(r.lines) as l (brand text, sku text, qty integer)
    full join jsonb_to_recordset(p_unit_prices) as u (brand text, sku text, unit_vnd bigint) on u.brand = l.brand and u.sku = l.sku
    where l.sku is null or u.sku is null;
  if nx > 0 then raise exception using message = 'P_QUOTE_TERMS_INVALID'; end if;
  select jsonb_agg(jsonb_build_object('brand', l.brand, 'sku', l.sku, 'qty', l.qty, 'unitVnd', u.unit_vnd) order by l.brand collate "C", l.sku collate "C") into terms
    from jsonb_to_recordset(r.lines) as l (brand text, sku text, qty integer)
    join jsonb_to_recordset(p_unit_prices) as u (brand text, sku text, unit_vnd bigint) on u.brand = l.brand and u.sku = l.sku;
  if terms is null or jsonb_array_length(terms) <> jsonb_array_length(r.lines) then raise exception using message = 'P_QUOTE_TERMS_INVALID'; end if;
  update dpg_pilot.p_quote set status = 'superseded' where rfq_id = a_rfq and status = 'issued';
  select coalesce(max(version), 0) + 1 into ver from dpg_pilot.p_quote where rfq_id = a_rfq;
  insert into dpg_pilot.p_quote (rfq_id, version, status, terms, terms_digest) values (a_rfq, ver, 'issued', terms, md5(terms::text));
  insert into dpg_pilot.p_history (subject_kind, subject_id, kind, body, internal) values ('rfq', a_rfq, 'quote_issued', 'quote version ' || ver, false);
  insert into dpg_pilot.p_history (subject_kind, subject_id, kind, body, internal) values ('rfq', a_rfq, 'internal_note', 'staff note', true);
  return ver;
end
$fn$;

create function dpg_pilot.p_withdraw_quote(p_staff uuid, a_rfq uuid, p_version integer) returns boolean language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare n integer;
begin
  if not exists (select 1 from dpg_pilot.p_principal where id = p_staff and kind = 'staff') then raise exception using message = 'P_NOT_FOUND'; end if;
  perform 1 from dpg_pilot.p_rfq where id = a_rfq for update;
  update dpg_pilot.p_quote set status = 'withdrawn' where rfq_id = a_rfq and version = p_version and status = 'issued';
  get diagnostics n = row_count;
  return n = 1;
end
$fn$;

-- COM-08 accept a quote version: creates the single Order at the exact negotiated terms; lock order rfq -> quote -> order
create function dpg_pilot.p_accept_quote(a_principal uuid, a_rfq uuid, p_version integer, p_key text) returns jsonb language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_pilot.p_rfq; q dpg_pilot.p_quote; o dpg_pilot.p_order; oid uuid; sub bigint; lst integer;
begin
  if not exists (select 1 from dpg_pilot.p_grant where principal_id = a_principal and subject_kind = 'rfq' and subject_id = a_rfq and active) then
    raise exception using message = 'P_NOT_FOUND';
  end if;
  select * into r from dpg_pilot.p_rfq where id = a_rfq for update;
  if r.status = 'converted' then
    select * into o from dpg_pilot.p_order where id = r.converted_order;
    select * into q from dpg_pilot.p_quote where rfq_id = a_rfq and version = p_version;
    if q.status = 'accepted' then return jsonb_build_object('orderId', o.id, 'replay', true); end if;
    raise exception using message = 'P_ALREADY_CONVERTED';
  end if;
  select * into q from dpg_pilot.p_quote where rfq_id = a_rfq and version = p_version for update;
  if not found then raise exception using message = 'P_NOT_FOUND'; end if;
  select max(version) into lst from dpg_pilot.p_quote where rfq_id = a_rfq;
  if q.status = 'withdrawn' then raise exception using message = 'P_QUOTE_WITHDRAWN'; end if;
  if q.status <> 'issued' or q.version <> lst then raise exception using message = 'P_QUOTE_NOT_CURRENT'; end if;
  select sum((x ->> 'unitVnd')::bigint * (x ->> 'qty')::integer) into sub from jsonb_array_elements(q.terms) x;
  insert into dpg_pilot.p_order (principal_id, idem_key, request_digest, terms_digest, source, source_rfq, lines, subtotal_vnd, voucher_vnd)
    values (a_principal, coalesce(p_key, 'quote-' || a_rfq || '-' || p_version), q.terms_digest, q.terms_digest, 'quote', a_rfq, q.terms, sub, 0)
    returning id into oid;
  update dpg_pilot.p_quote set status = 'accepted' where rfq_id = a_rfq and version = p_version;
  update dpg_pilot.p_rfq set status = 'converted', converted_order = oid where id = a_rfq;
  insert into dpg_pilot.p_grant (principal_id, subject_kind, subject_id) values (a_principal, 'order', oid);
  insert into dpg_pilot.p_history (subject_kind, subject_id, kind, body) values ('order', oid, 'placed', 'converted from quote ' || p_version);
  return jsonb_build_object('orderId', oid, 'replay', false);
end
$fn$;

create function dpg_pilot.p_confirm_fees(p_staff uuid, a_order uuid, p_fee bigint) returns boolean language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare n integer;
begin
  if not exists (select 1 from dpg_pilot.p_principal where id = p_staff and kind = 'staff') then raise exception using message = 'P_NOT_FOUND'; end if;
  if p_fee is null or p_fee < 0 then raise exception using message = 'P_FEE_INVALID'; end if;
  update dpg_pilot.p_order set fee_state = 'confirmed', fee_vnd = p_fee, payable_vnd = subtotal_vnd - voucher_vnd + p_fee where id = a_order and fee_state = 'pending';
  get diagnostics n = row_count;
  return n = 1;
end
$fn$;

-- COM-05/07: reads need a principal with an ACTIVE grant; generic denial (NULL) otherwise; customer view never has internal notes
create function dpg_pilot.p_read_order(a_principal uuid, a_order uuid) returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object('orderId', o.id, 'status', o.status, 'lines', o.lines, 'subtotalVnd', o.subtotal_vnd, 'voucherVnd', o.voucher_vnd,
           'feeState', o.fee_state, 'payableVnd', o.payable_vnd,
           'history', (select coalesce(jsonb_agg(h.kind order by h.at, h.id), '[]'::jsonb) from dpg_pilot.p_history h where h.subject_kind = 'order' and h.subject_id = o.id and not h.internal))
  from dpg_pilot.p_order o
  where o.id = a_order and exists (select 1 from dpg_pilot.p_grant g where g.principal_id = a_principal and g.subject_kind = 'order' and g.subject_id = o.id and g.active)
$fn$;
create function dpg_pilot.p_read_rfq(a_principal uuid, a_rfq uuid) returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object('rfqId', r.id, 'status', r.status, 'lines', r.lines, 'convertedOrder', r.converted_order,
           'quotes', (select coalesce(jsonb_agg(jsonb_build_object('version', q.version, 'status', q.status, 'terms', q.terms) order by q.version), '[]'::jsonb) from dpg_pilot.p_quote q where q.rfq_id = r.id),
           'history', (select coalesce(jsonb_agg(h.kind order by h.at, h.id), '[]'::jsonb) from dpg_pilot.p_history h where h.subject_kind = 'rfq' and h.subject_id = r.id and not h.internal))
  from dpg_pilot.p_rfq r
  where r.id = a_rfq and exists (select 1 from dpg_pilot.p_grant g where g.principal_id = a_principal and g.subject_kind = 'rfq' and g.subject_id = r.id and g.active)
$fn$;
create function dpg_pilot.p_my_subjects(a_principal uuid) returns table (subject_kind text, subject_id uuid) language sql stable security definer
  set search_path = pg_catalog, pg_temp as $fn$
  select subject_kind, subject_id from dpg_pilot.p_grant where principal_id = a_principal and active order by subject_kind, subject_id
$fn$;
create function dpg_pilot.p_revoke_grant(p_staff uuid, a_principal uuid, p_kind text, p_subject uuid) returns boolean language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp as $fn$
declare n integer;
begin
  if not exists (select 1 from dpg_pilot.p_principal where id = p_staff and kind = 'staff') then raise exception using message = 'P_NOT_FOUND'; end if;
  update dpg_pilot.p_grant set active = false where principal_id = a_principal and subject_kind = p_kind and subject_id = p_subject and active;
  get diagnostics n = row_count;
  return n = 1;
end
$fn$;

-- ---------------------------------------------------------------- access: functions only, never PUBLIC, never tables
revoke all on all functions in schema dpg_pilot from public;
grant execute on function
  dpg_pilot.p_list_products(jsonb, integer, integer), dpg_pilot.p_facet_counts(jsonb), dpg_pilot.p_search(text), dpg_pilot.p_pdp(text, text),
  dpg_pilot.p_reconcile(), dpg_pilot.p_cart_check(jsonb, bigint, boolean), dpg_pilot.p_read_order(uuid, uuid), dpg_pilot.p_read_rfq(uuid, uuid),
  dpg_pilot.p_my_subjects(uuid), dpg_pilot.p_resolve_lines(jsonb), dpg_pilot.p_request_digest(jsonb, bigint, boolean)
  to dpg_pilot_ro, dpg_pilot_rw;
grant execute on function
  dpg_pilot.p_session(), dpg_pilot.p_new_principal(text), dpg_pilot.p_submit_order(uuid, text, jsonb, text, bigint, boolean),
  dpg_pilot.p_submit_rfq(uuid, text, jsonb), dpg_pilot.p_issue_quote(uuid, uuid, jsonb), dpg_pilot.p_withdraw_quote(uuid, uuid, integer),
  dpg_pilot.p_accept_quote(uuid, uuid, integer, text), dpg_pilot.p_confirm_fees(uuid, uuid, bigint), dpg_pilot.p_revoke_grant(uuid, uuid, text, uuid)
  to dpg_pilot_rw;

-- registry (S2 registry table): every object this step creates
insert into dpg_pilot.pilot_object (kind, identity, note)
select 'table', 'dpg_pilot.' || c.relname, 'S3 test-pilot-slice' from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'dpg_pilot' and c.relkind = 'r' and c.relname like 'p\_%'
union all
select 'view', 'dpg_pilot.' || c.relname, 'S3 test-pilot-slice' from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'dpg_pilot' and c.relkind = 'v' and c.relname like 'p\_%'
union all
select 'function', 'dpg_pilot.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', 'S3 test-pilot-slice'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'dpg_pilot' and p.proname like 'p\_%';

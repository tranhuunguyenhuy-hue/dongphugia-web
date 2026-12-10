-- #717: bootstrap the closed independent schema on Production. Adopt the accepted TEST baseline by exact SQL-step ledger proofs.
do $bootstrap$
begin
  if exists(select 1 from dpg_control.target_contract where project_name = 'dongphugia-phase2-preview-290' and environment = 'preview_synthetic' and not production_data_allowed and not production_writes_allowed)
     or (exists(select 1 from dpg_control.target_contract where environment = 'ci_synthetic') and to_regnamespace('dpg_txn') is not null) then
    if exists (
      select 1 from (values
      ('test-commerce-foundation','objects','eceb9003c9379298e86d371e2f188e91a0d1ea2e8a5a07cbebf240ee26e95ef0'),
      ('test-commerce-foundation','intake-login','68e62efb78a13651ce81d78c9d3d96c4305a093c1ae311d1ec4ad5e4ef48937d'),
      ('test-commerce-foundation','open-gate','838bc89e98e7a3d7be1dca20635a45c39d6dd732af0b3dfdca1a4b62e1a2e773'),
      ('test-commerce-foundation','admin-inbox','b9dece5059d0ed6330849f91a55dc085afe52da1bf830caa8725e13d487fb43b'),
      ('test-commerce-foundation','rfq-submit-probe','11d378873f23d90328672ad20719c22d7835fd10dd87fda0b41799d7f38426a4'),
      ('test-commerce-ops','ops-schema','4568bcadba2b9d0699c2a3e44a93986c6256d20d52048bcc02299f7fba86fb99'),
      ('test-commerce-ops','ops-functions','fbfec3c7c9b4b8efe2a09546b5572b522ff177fb5c58ed5eb2688ec81a34524f'),
      ('test-commerce-ops','submissions-fix','a26bce06e470123f992d1ec00a404a3e0fa480c971de99a23d6366be09a1c405'),
      ('test-commerce-orders','orders','8ca2c522fdecd41d2c6429b61784a52ce65369c1c4d0e6a8523986c9a0e11ca0')
      ) as expected(plan_id, step_id, digest)
      where not exists (select 1 from dpg_release.step_ledger l where l.plan_id = expected.plan_id and l.step_id = expected.step_id
        and l.step_digest = expected.digest and l.environment = 'test' and l.status = 'applied')
    ) or (select mode from dpg_txn.gate where singleton) is distinct from 'v2'
    then raise exception 'COMMERCE_TEST_BASELINE_UNPROVEN'; end if;
    return;
  end if;
  if not exists(select 1 from dpg_control.target_contract where
    (project_name = 'dongphugia-runtime' and environment = 'preview' and production_data_allowed and production_writes_allowed and hard_database_ceiling_bytes = 419430400)
    or (project_name = 'dpg-release-ci' and environment = 'ci_synthetic' and not production_data_allowed and not production_writes_allowed))
  then raise exception 'COMMERCE_TARGET_UNAPPROVED'; end if;

create schema dpg_txn;
comment on schema dpg_txn is 'Release 02 #703 Commerce Foundation (TEST). Independent of dpg_commerce. Functions only.';

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'dpg_txn_intake') then
    create role dpg_txn_intake nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'dpg_txn_staff') then
    create role dpg_txn_staff nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
  end if;
end
$roles$;
revoke all on schema dpg_txn from public;
grant usage on schema dpg_txn to dpg_txn_intake, dpg_txn_staff;

-- ------------------------------------------------------------------ tables (no grants)
-- Fence (SEQ-RFQ step 2): every customer function reads this row FOR SHARE first; only mode 'v2' serves. Default closed.
create table dpg_txn.gate (
  singleton boolean primary key default true check (singleton),
  mode text not null default 'closed' check (mode in ('closed', 'v2')),
  changed_at timestamptz not null default clock_timestamp()
);
insert into dpg_txn.gate default values;

-- Guest principal. Only the SHA-256 of the Worker-issued HttpOnly cookie token is stored (never the token, never a client id).
create table dpg_txn.principal (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default clock_timestamp()
);

create table dpg_txn.rfq (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^BG-[0-9A-F]{10}$'),
  principal_id uuid not null references dpg_txn.principal (id),
  status text not null default 'new' check (status in ('new', 'processing', 'done', 'cancelled')),
  version integer not null default 0 check (version >= 0),
  contact_name text not null check (char_length(contact_name) between 2 and 120),
  contact_phone text not null check (contact_phone ~ '^(\+?84|0)[0-9]{9,10}$'),
  contact_email text check (contact_email is null or char_length(contact_email) between 3 and 200),
  note text check (note is null or char_length(note) <= 1500),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index rfq_inbox_idx on dpg_txn.rfq (status, created_at desc, id);

-- Immutable snapshot of the request lines: exact SKU, quantity, optional NON-BINDING desired unit price (Roadmap 3.21). Never a price, voucher or total.
create table dpg_txn.rfq_line (
  rfq_id uuid not null references dpg_txn.rfq (id),
  line_no integer not null check (line_no >= 1),
  sku_id bigint not null,
  brand text not null,
  mfr_code text not null,
  product_key text,
  name text not null,
  option_label text,
  qty integer not null check (qty >= 1),
  desired_unit_vnd bigint check (desired_unit_vnd is null or desired_unit_vnd > 0),
  primary key (rfq_id, line_no),
  unique (rfq_id, sku_id)
);

-- Access grant (checked FIRST for every private read): per principal, revocable, optionally expiring. No grant => generic denial.
create table dpg_txn.access_grant (
  principal_id uuid not null references dpg_txn.principal (id),
  subject_kind text not null check (subject_kind in ('rfq', 'order')),
  subject_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  revoked_at timestamptz,
  primary key (principal_id, subject_kind, subject_id)
);
create index access_grant_subject_idx on dpg_txn.access_grant (subject_kind, subject_id);

-- Idempotency ledger. (operation, key_hash) is unique across ALL principals (a foreign key never resolves to another principal's result);
-- (operation, principal, attempt_id) is unique too: one attempt, one key (CM-23).
create table dpg_txn.attempt (
  operation text not null check (operation in ('rfq.submit', 'order.submit', 'quote.accept', 'quote.decline', 'rfq.adjust', 'order.change', 'order.consent')),
  key_hash bytea not null check (octet_length(key_hash) = 32),
  principal_id uuid not null references dpg_txn.principal (id),
  attempt_id text not null check (attempt_id ~ '^[A-Za-z0-9._:-]{8,100}$'),
  origin text not null check (origin in ('cart', 'buy_now', 'rfq_draft', 'customer_action')),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  subject_kind text not null check (subject_kind in ('rfq', 'order')),
  subject_id uuid not null,
  submitted_lines jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (operation, key_hash),
  unique (operation, principal_id, attempt_id)
);
create index attempt_principal_idx on dpg_txn.attempt (principal_id, created_at desc);

-- Append-only history. 'internal_note' events are staff-only and never reach a customer view (CM-16).
create table dpg_txn.event (
  id bigint generated always as identity primary key,
  subject_kind text not null check (subject_kind in ('rfq', 'order')),
  subject_id uuid not null,
  kind text not null check (kind in ('submitted', 'status_changed', 'internal_note', 'fees_confirmed', 'payment_instruction_issued', 'payment_instruction_voided', 'payment_recorded',
  'fulfilment_recorded', 'quote_issued', 'quote_replaced', 'quote_withdrawn', 'quote_declined', 'quote_accepted', 'order_from_quote', 'adjustment_requested', 'adjustment_answered', 'adjustment_declined',
  'negotiation_note', 'change_requested', 'change_rejected', 'change_cancel_accepted', 'change_proposed', 'change_consented', 'change_declined')),
  customer_visible boolean not null,
  detail text check (detail is null or char_length(detail) <= 1500),
  actor text not null check (actor in ('customer', 'staff', 'system')),
  staff_ref text check (staff_ref is null or char_length(staff_ref) <= 64),
  created_at timestamptz not null default clock_timestamp(),
  check ((kind = 'internal_note') = (not customer_visible))
);
create index event_subject_idx on dpg_txn.event (subject_kind, subject_id, id);

-- Existing limits are kept as technical parameters (IP 8 per 10 minutes, phone 5 per hour); no new limit is invented.
create table dpg_txn.rate_bucket (
  kind text not null check (kind in ('ip', 'phone')),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  n integer not null check (n >= 0),
  primary key (kind, key_hash)
);

-- Snapshots never change: lines, ledger rows and events are append-only.
create function dpg_txn.trg_immutable() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  raise exception using message = 'DPG_TXN_IMMUTABLE', detail = tg_table_name;
end
$fn$;
create trigger rfq_line_immutable before update or delete on dpg_txn.rfq_line for each row execute function dpg_txn.trg_immutable();
create trigger attempt_immutable before update or delete on dpg_txn.attempt for each row execute function dpg_txn.trg_immutable();
create trigger event_immutable before update or delete on dpg_txn.event for each row execute function dpg_txn.trg_immutable();
-- A request's identity (code, principal, contact, creation time) never changes; only status/version/updated_at move, through staff functions.
create function dpg_txn.trg_rfq_identity() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' then raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'rfq'; end if;
  if new.id <> old.id or new.code <> old.code or new.principal_id <> old.principal_id or new.contact_name <> old.contact_name
     or new.contact_phone <> old.contact_phone or new.contact_email is distinct from old.contact_email or new.note is distinct from old.note
     or new.created_at <> old.created_at then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'rfq';
  end if;
  return new;
end
$fn$;
create trigger rfq_identity before update or delete on dpg_txn.rfq for each row execute function dpg_txn.trg_rfq_identity();

alter table dpg_txn.gate enable row level security;
alter table dpg_txn.principal enable row level security;
alter table dpg_txn.rfq enable row level security;
alter table dpg_txn.rfq_line enable row level security;
alter table dpg_txn.access_grant enable row level security;
alter table dpg_txn.attempt enable row level security;
alter table dpg_txn.event enable row level security;
alter table dpg_txn.rate_bucket enable row level security;

-- ------------------------------------------------------------------ helpers (not executable by callers)
-- Canonical line normalisation: [{"sku":"123","qty":2,"desired":150000?}] -> rows. Anything malformed returns no row / null and is refused by the caller.
create function dpg_txn.parse_lines(p_lines jsonb)
  returns table (ord integer, sku_id bigint, qty integer, desired_unit_vnd bigint, wellformed boolean)
  language sql immutable set search_path = pg_catalog, pg_temp as $fn$
  select e.ord::integer,
         case when jsonb_typeof(e.v -> 'sku') = 'string' and (e.v ->> 'sku') ~ '^[1-9][0-9]{0,17}$' then (e.v ->> 'sku')::bigint end,
         case when jsonb_typeof(e.v -> 'qty') = 'number' and (e.v ->> 'qty') ~ '^[1-9][0-9]{0,8}$' then (e.v ->> 'qty')::integer end,
         case when e.v ? 'desired' and jsonb_typeof(e.v -> 'desired') = 'number' and (e.v ->> 'desired') ~ '^[1-9][0-9]{0,14}$' then (e.v ->> 'desired')::bigint end,
         jsonb_typeof(e.v) = 'object'
           and jsonb_typeof(e.v -> 'sku') = 'string' and (e.v ->> 'sku') ~ '^[1-9][0-9]{0,17}$'
           and jsonb_typeof(e.v -> 'qty') = 'number' and (e.v ->> 'qty') ~ '^[1-9][0-9]{0,8}$'
           and (not (e.v ? 'desired') or e.v -> 'desired' = 'null'::jsonb
                or (jsonb_typeof(e.v -> 'desired') = 'number' and (e.v ->> 'desired') ~ '^[1-9][0-9]{0,14}$'))
  from jsonb_array_elements(p_lines) with ordinality as e (v, ord)
$fn$;

create function dpg_txn.err(p_code text, p_details jsonb default null) returns jsonb
  language sql immutable set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_strip_nulls(jsonb_build_object('ok', false, 'code', p_code, 'details', p_details))
$fn$;

-- The RFQ as the customer sees it (never contact values, never an internal note, never a price).
create function dpg_txn.rfq_view(p_rfq uuid) returns jsonb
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

create function dpg_txn.grant_active(p_principal uuid, p_kind text, p_subject uuid) returns boolean
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select exists (select 1 from dpg_txn.access_grant g
                 where g.principal_id = p_principal and g.subject_kind = p_kind and g.subject_id = p_subject
                   and g.revoked_at is null and (g.expires_at is null or g.expires_at > clock_timestamp()))
$fn$;

create function dpg_txn.principal_of(p_token_hash bytea) returns uuid
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select p.id from dpg_txn.principal p where p_token_hash is not null and octet_length(p_token_hash) = 32 and p.token_hash = p_token_hash
$fn$;

-- Existing limits as technical parameters: a bucket counts NEW commit attempts; the counter survives a business refusal (functions return, they do not raise).
create function dpg_txn.rate_take(p_kind text, p_key text, p_window interval, p_limit integer) returns boolean
  language plpgsql volatile set search_path = pg_catalog, pg_temp as $fn$
declare w timestamptz; c integer;
begin
  w := to_timestamp(floor(extract(epoch from clock_timestamp()) / extract(epoch from p_window)) * extract(epoch from p_window));
  -- one row per hashed key: a new window resets the counter in place (no deletion, bounded by the number of distinct hashed keys)
  insert into dpg_txn.rate_bucket as b (kind, key_hash, window_start, n) values (p_kind, p_key, w, 1)
    on conflict (kind, key_hash) do update set n = case when b.window_start = excluded.window_start then b.n + 1 else 1 end, window_start = excluded.window_start
    returning n into c;
  return c <= p_limit;
end
$fn$;

-- ------------------------------------------------------------------ COM-02 · guest session bootstrap
-- The Worker generates a random token, hashes it (SHA-256) and calls this; the principal id is never client-supplied.
create function dpg_txn.session_bootstrap(p_token_hash bytea) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid;
begin
  select mode into g from dpg_txn.gate for share;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then return dpg_txn.err('SESSION_REQUIRED'); end if;
  select id into pid from dpg_txn.principal where token_hash = p_token_hash;
  if found then return jsonb_build_object('ok', true, 'session', 'existing'); end if;
  insert into dpg_txn.principal (token_hash) values (p_token_hash) on conflict (token_hash) do nothing returning id into pid;
  return jsonb_build_object('ok', true, 'session', case when pid is null then 'existing' else 'established' end);
end
$fn$;

-- ------------------------------------------------------------------ COM-04 · submit RFQ (SEQ-RFQ)
-- input: {"attemptId": str, "contact": {name, phone, email?, note?}, "lines": [{"sku","qty","desired"?}]}
-- Order of operations: fence -> principal -> locks (attempt, key) -> ownership/replay BEFORE new-attempt guards -> guards -> single commit.
create function dpg_txn.rfq_submit(p_token_hash bytea, p_key text, p_ip_hash text, p_input jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare
  g text; pid uuid; kh bytea; att text; org text; contact jsonb; phone text; lines jsonb; n_in integer; n_dup integer;
  rh text; led dpg_txn.attempt; bound dpg_txn.attempt; rid uuid; rcode text; n_found integer; n_quote integer; snap jsonb; tries integer := 0;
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
  org := coalesce(p_input ->> 'origin', 'rfq_draft');
  if org <> 'rfq_draft' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"origin","code":"ENUM"}]}'); end if;
  contact := p_input -> 'contact'; lines := p_input -> 'lines';
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then return dpg_txn.err('INVALID_ITEMS'); end if;
  if jsonb_typeof(contact) is distinct from 'object' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"contact","code":"REQUIRED"}]}'); end if;
  phone := regexp_replace(coalesce(contact ->> 'phone', ''), '[ .()-]', '', 'g');
  if coalesce(contact ->> 'name', '') !~ '^.{2,120}$' or coalesce(contact ->> 'name', '') ~ '^\s+$' then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"name","code":"INVALID_NAME"}]}'); end if;
  if phone !~ '^(\+?84|0)[0-9]{9,10}$' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"phone","code":"INVALID_PHONE"}]}'); end if;
  if coalesce(contact ->> 'email', '') <> '' and (contact ->> 'email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(contact ->> 'email') > 200) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"email","code":"INVALID_EMAIL"}]}'); end if;
  if char_length(coalesce(contact ->> 'note', '')) > 1500 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"note","code":"INVALID_NOTE"}]}'); end if;

  -- shape errors first, each with its own catalogue code (never echoing a value)
  if exists (select 1 from jsonb_array_elements(lines) e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'sku') is distinct from 'string' or (e ->> 'sku') !~ '^[1-9][0-9]{0,17}$') then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"TYPE"}]}'); end if;
  if exists (select 1 from jsonb_array_elements(lines) e where jsonb_typeof(e -> 'qty') is distinct from 'number' or (e ->> 'qty') !~ '^[1-9][0-9]{0,8}$') then
    return dpg_txn.err('INVALID_QUANTITY'); end if;
  if exists (select 1 from jsonb_array_elements(lines) e where e ? 'desired' and e -> 'desired' <> 'null'::jsonb
               and (jsonb_typeof(e -> 'desired') <> 'number' or (e ->> 'desired') !~ '^[1-9][0-9]{0,14}$')) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"desired","code":"RANGE"}]}'); end if;
  select count(*), count(*) - count(distinct sku_id) into n_in, n_dup from dpg_txn.parse_lines(lines);
  if n_dup > 0 then return dpg_txn.err('DUPLICATE_LINE'); end if;

  kh := sha256(convert_to(p_key, 'UTF8'));
  -- One normalised request: same attempt, contact and lines (order-independent) hash equally; any change is a different payload.
  rh := encode(sha256(convert_to(jsonb_build_object('op', 'rfq.submit', 'attemptId', att, 'origin', org,
          'contact', jsonb_build_object('name', btrim(contact ->> 'name'), 'phone', phone, 'email', nullif(btrim(coalesce(contact ->> 'email', '')), ''), 'note', nullif(btrim(coalesce(contact ->> 'note', '')), '')),
          'lines', (select jsonb_agg(jsonb_build_array(pl.sku_id, pl.qty, pl.desired_unit_vnd) order by pl.sku_id) from dpg_txn.parse_lines(lines) pl))::text, 'UTF8')), 'hex');

  -- fixed lock order: attempt binding first, then the key
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:attempt:' || pid::text || ':rfq.submit:' || att, 0));
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:key:rfq.submit:' || encode(kh, 'hex'), 0));

  select * into led from dpg_txn.attempt a where a.operation = 'rfq.submit' and a.key_hash = kh;
  if found then
    -- a key held by ANOTHER principal: the single refusal, nothing disclosed
    if led.principal_id <> pid then return dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED'); end if;
    -- re-read the CURRENT authority on the stored attempt before any replay or conflict disclosure
    if not dpg_txn.grant_active(pid, led.subject_kind, led.subject_id) then return dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED'); end if;
    if led.request_hash <> rh then return dpg_txn.err('IDEMPOTENCY_KEY_REUSED'); end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'rfq', dpg_txn.rfq_view(led.subject_id), 'submittedLines', led.submitted_lines);
  end if;
  -- one attempt, one key (CM-23): the same attemptId under ANOTHER key in the owner's scope writes nothing
  select * into bound from dpg_txn.attempt a where a.operation = 'rfq.submit' and a.principal_id = pid and a.attempt_id = att;
  if found then return dpg_txn.err('ATTEMPT_KEY_MISMATCH'); end if;

  -- guards of a NEW attempt: every line must be an RFQ-eligible public option NOW
  select count(*), count(*) filter (where o.can_quote) into n_found, n_quote
    from dpg_txn.parse_lines(lines) pl join dpg_catalog.public_option o on o.sku_id = pl.sku_id and o.market = 'VN';
  if n_found < n_in then return dpg_txn.err('PRODUCT_UNAVAILABLE'); end if;
  if n_quote < n_in then return dpg_txn.err('ITEMS_NOT_RFQ_ELIGIBLE'); end if;

  -- existing limits (IP 8 / 10 min, phone 5 / hour), counted only for a new commit attempt and kept when the attempt is refused
  if not dpg_txn.rate_take('ip', p_ip_hash, interval '10 minutes', 8) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":600}'); end if;
  if not dpg_txn.rate_take('phone', encode(sha256(convert_to(phone, 'UTF8')), 'hex'), interval '1 hour', 5) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":3600}'); end if;

  loop
    rcode := 'BG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    insert into dpg_txn.rfq (code, principal_id, contact_name, contact_phone, contact_email, note)
      values (rcode, pid, btrim(contact ->> 'name'), phone, nullif(btrim(coalesce(contact ->> 'email', '')), ''), nullif(btrim(coalesce(contact ->> 'note', '')), ''))
      on conflict (code) do nothing returning id into rid;
    exit when rid is not null;
    tries := tries + 1;
    if tries > 5 then return dpg_txn.err('INTERNAL_ERROR'); end if;
  end loop;
  insert into dpg_txn.rfq_line (rfq_id, line_no, sku_id, brand, mfr_code, product_key, name, option_label, qty, desired_unit_vnd)
    select rid, row_number() over (order by pl.ord)::integer, pl.sku_id, o.brand, o.mfr_code, o.product_key, o.name, nullif(btrim(coalesce(o.option_label, '')), ''), pl.qty, pl.desired_unit_vnd
    from dpg_txn.parse_lines(lines) pl join dpg_catalog.public_option o on o.sku_id = pl.sku_id and o.market = 'VN';
  snap := (select jsonb_agg(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'qty', l.qty) order by l.line_no) from dpg_txn.rfq_line l where l.rfq_id = rid);
  insert into dpg_txn.access_grant (principal_id, subject_kind, subject_id) values (pid, 'rfq', rid);
  insert into dpg_txn.attempt (operation, key_hash, principal_id, attempt_id, origin, request_hash, subject_kind, subject_id, submitted_lines)
    values ('rfq.submit', kh, pid, att, org, rh, 'rfq', rid, snap);
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('rfq', rid, 'submitted', true, 'customer');
  return jsonb_build_object('ok', true, 'replayed', false, 'rfq', dpg_txn.rfq_view(rid), 'submittedLines', snap);
end
$fn$;

-- ------------------------------------------------------------------ COM-06 · principal recovery list (own principal, CURRENTLY active grants only)
create function dpg_txn.submissions_list(p_token_hash bytea) returns jsonb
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

-- ------------------------------------------------------------------ COM-07 · customer read of an RFQ (grant first)
create function dpg_txn.rfq_read(p_token_hash bytea, p_code text) returns jsonb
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

-- ------------------------------------------------------------------ ADM-COM-01 (relevant slice) · new RFQ staff inbox
-- Staff reach these only through role dpg_txn_staff (SET-only membership of the Admin API role). Role permission and assignment are checked by the
-- Admin API before the call; contact values are staff-visible, the customer's idempotency ledger is never exposed.
create function dpg_txn.admin_rfq_list(p_status text, p_limit integer, p_offset integer) returns jsonb
  language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object('ok', true,
    'total', (select count(*) from dpg_txn.rfq r where p_status is null or r.status = p_status),
    'items', coalesce((select jsonb_agg(x.j order by x.created_at desc, x.id) from (
        select r.id, r.created_at, jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status, 'version', r.version, 'customerName', r.contact_name,
               'customerPhone', r.contact_phone, 'lineCount', (select count(*) from dpg_txn.rfq_line l where l.rfq_id = r.id), 'createdAt', r.created_at) j
        from dpg_txn.rfq r where p_status is null or r.status = p_status
        order by r.created_at desc, r.id limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb))
$fn$;

create function dpg_txn.admin_rfq_get(p_code text) returns jsonb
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

-- status new -> processing -> done | cancelled (operational status only; quote issuance and acceptance are #704). expected_version = optimistic concurrency.
create function dpg_txn.admin_rfq_set_status(p_code text, p_status text, p_expected_version integer, p_staff_ref text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq; ok boolean;
begin
  select * into r from dpg_txn.rfq where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if r.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  ok := (r.status = 'new' and p_status in ('processing', 'cancelled')) or (r.status = 'processing' and p_status in ('done', 'cancelled'));
  if not ok then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"status","code":"ENUM"}]}'); end if;
  update dpg_txn.rfq set status = p_status, version = version + 1, updated_at = clock_timestamp() where id = r.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('rfq', r.id, 'status_changed', true, p_status, 'staff', left(p_staff_ref, 64));
  return jsonb_build_object('ok', true, 'status', p_status, 'version', r.version + 1);
end
$fn$;

create function dpg_txn.admin_rfq_add_note(p_code text, p_note text, p_expected_version integer, p_staff_ref text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq;
begin
  if p_note is null or char_length(btrim(p_note)) not between 1 and 1500 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"note","code":"RANGE"}]}'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if r.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  update dpg_txn.rfq set version = version + 1, updated_at = clock_timestamp() where id = r.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('rfq', r.id, 'internal_note', false, btrim(p_note), 'staff', left(p_staff_ref, 64));
  return jsonb_build_object('ok', true, 'version', r.version + 1);
end
$fn$;

-- ------------------------------------------------------------------ access: functions only, never PUBLIC, never tables
revoke all on all tables in schema dpg_txn from public;
revoke all on all sequences in schema dpg_txn from public;
revoke all on all functions in schema dpg_txn from public;
grant execute on function
  dpg_txn.session_bootstrap(bytea), dpg_txn.rfq_submit(bytea, text, text, jsonb), dpg_txn.submissions_list(bytea), dpg_txn.rfq_read(bytea, text)
  to dpg_txn_intake;
grant execute on function
  dpg_txn.admin_rfq_list(text, integer, integer), dpg_txn.admin_rfq_get(text), dpg_txn.admin_rfq_set_status(text, text, integer, text),
  dpg_txn.admin_rfq_add_note(text, text, integer, text)
  to dpg_txn_staff;

-- The definer functions read the CURRENT catalogue projection dpg_catalog.public_option (one batched probe by sku id); no grant on dpg_catalog is added.


create or replace function dpg_txn.rfq_submit(p_token_hash bytea, p_key text, p_ip_hash text, p_input jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare
  g text; pid uuid; kh bytea; att text; org text; contact jsonb; phone text; lines jsonb; n_in integer; n_dup integer;
  rh text; led dpg_txn.attempt; bound dpg_txn.attempt; rid uuid; rcode text; n_found integer; n_quote integer; snap jsonb; tries integer := 0; ids bigint[];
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
  org := coalesce(p_input ->> 'origin', 'rfq_draft');
  if org <> 'rfq_draft' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"origin","code":"ENUM"}]}'); end if;
  contact := p_input -> 'contact'; lines := p_input -> 'lines';
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then return dpg_txn.err('INVALID_ITEMS'); end if;
  if jsonb_typeof(contact) is distinct from 'object' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"contact","code":"REQUIRED"}]}'); end if;
  phone := regexp_replace(coalesce(contact ->> 'phone', ''), '[ .()-]', '', 'g');
  if coalesce(contact ->> 'name', '') !~ '^.{2,120}$' or coalesce(contact ->> 'name', '') ~ '^\s+$' then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"name","code":"INVALID_NAME"}]}'); end if;
  if phone !~ '^(\+?84|0)[0-9]{9,10}$' then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"phone","code":"INVALID_PHONE"}]}'); end if;
  if coalesce(contact ->> 'email', '') <> '' and (contact ->> 'email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(contact ->> 'email') > 200) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"email","code":"INVALID_EMAIL"}]}'); end if;
  if char_length(coalesce(contact ->> 'note', '')) > 1500 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"note","code":"INVALID_NOTE"}]}'); end if;

  -- shape errors first, each with its own catalogue code (never echoing a value)
  if exists (select 1 from jsonb_array_elements(lines) e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'sku') is distinct from 'string' or (e ->> 'sku') !~ '^[1-9][0-9]{0,17}$') then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"TYPE"}]}'); end if;
  if exists (select 1 from jsonb_array_elements(lines) e where jsonb_typeof(e -> 'qty') is distinct from 'number' or (e ->> 'qty') !~ '^[1-9][0-9]{0,8}$') then
    return dpg_txn.err('INVALID_QUANTITY'); end if;
  if exists (select 1 from jsonb_array_elements(lines) e where e ? 'desired' and e -> 'desired' <> 'null'::jsonb
               and (jsonb_typeof(e -> 'desired') <> 'number' or (e ->> 'desired') !~ '^[1-9][0-9]{0,14}$')) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"desired","code":"RANGE"}]}'); end if;
  select count(*), count(*) - count(distinct sku_id) into n_in, n_dup from dpg_txn.parse_lines(lines);
  if n_dup > 0 then return dpg_txn.err('DUPLICATE_LINE'); end if;

  kh := sha256(convert_to(p_key, 'UTF8'));
  -- One normalised request: same attempt, contact and lines (order-independent) hash equally; any change is a different payload.
  rh := encode(sha256(convert_to(jsonb_build_object('op', 'rfq.submit', 'attemptId', att, 'origin', org,
          'contact', jsonb_build_object('name', btrim(contact ->> 'name'), 'phone', phone, 'email', nullif(btrim(coalesce(contact ->> 'email', '')), ''), 'note', nullif(btrim(coalesce(contact ->> 'note', '')), '')),
          'lines', (select jsonb_agg(jsonb_build_array(pl.sku_id, pl.qty, pl.desired_unit_vnd) order by pl.sku_id) from dpg_txn.parse_lines(lines) pl))::text, 'UTF8')), 'hex');

  -- fixed lock order: attempt binding first, then the key
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:attempt:' || pid::text || ':rfq.submit:' || att, 0));
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:key:rfq.submit:' || encode(kh, 'hex'), 0));

  select * into led from dpg_txn.attempt a where a.operation = 'rfq.submit' and a.key_hash = kh;
  if found then
    -- a key held by ANOTHER principal: the single refusal, nothing disclosed
    if led.principal_id <> pid then return dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED'); end if;
    -- re-read the CURRENT authority on the stored attempt before any replay or conflict disclosure
    if not dpg_txn.grant_active(pid, led.subject_kind, led.subject_id) then return dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED'); end if;
    if led.request_hash <> rh then return dpg_txn.err('IDEMPOTENCY_KEY_REUSED'); end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'rfq', dpg_txn.rfq_view(led.subject_id), 'submittedLines', led.submitted_lines);
  end if;
  -- one attempt, one key (CM-23): the same attemptId under ANOTHER key in the owner's scope writes nothing
  select * into bound from dpg_txn.attempt a where a.operation = 'rfq.submit' and a.principal_id = pid and a.attempt_id = att;
  if found then return dpg_txn.err('ATTEMPT_KEY_MISMATCH'); end if;

  -- guards of a NEW attempt: every line must be an RFQ-eligible public option NOW
  -- the catalogue is probed by an id ARRAY so the planner pushes the filter into the view (joining the set-returning function instead materialises the whole view, about 600 ms per use on TEST)
  ids := array(select pl.sku_id from dpg_txn.parse_lines(lines) pl);
  select count(*), count(*) filter (where o.can_quote) into n_found, n_quote
    from dpg_catalog.public_option o where o.sku_id = any (ids) and o.market = 'VN';
  if n_found < n_in then return dpg_txn.err('PRODUCT_UNAVAILABLE'); end if;
  if n_quote < n_in then return dpg_txn.err('ITEMS_NOT_RFQ_ELIGIBLE'); end if;

  -- existing limits (IP 8 / 10 min, phone 5 / hour), counted only for a new commit attempt and kept when the attempt is refused
  if not dpg_txn.rate_take('ip', p_ip_hash, interval '10 minutes', 8) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":600}'); end if;
  if not dpg_txn.rate_take('phone', encode(sha256(convert_to(phone, 'UTF8')), 'hex'), interval '1 hour', 5) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":3600}'); end if;

  loop
    rcode := 'BG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    insert into dpg_txn.rfq (code, principal_id, contact_name, contact_phone, contact_email, note)
      values (rcode, pid, btrim(contact ->> 'name'), phone, nullif(btrim(coalesce(contact ->> 'email', '')), ''), nullif(btrim(coalesce(contact ->> 'note', '')), ''))
      on conflict (code) do nothing returning id into rid;
    exit when rid is not null;
    tries := tries + 1;
    if tries > 5 then return dpg_txn.err('INTERNAL_ERROR'); end if;
  end loop;
  insert into dpg_txn.rfq_line (rfq_id, line_no, sku_id, brand, mfr_code, product_key, name, option_label, qty, desired_unit_vnd)
    select rid, row_number() over (order by pl.ord)::integer, pl.sku_id, o.brand, o.mfr_code, o.product_key, o.name, nullif(btrim(coalesce(o.option_label, '')), ''), pl.qty, pl.desired_unit_vnd
    from dpg_txn.parse_lines(lines) pl join (select x.* from dpg_catalog.public_option x where x.sku_id = any (ids) and x.market = 'VN') o on o.sku_id = pl.sku_id;
  snap := (select jsonb_agg(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'qty', l.qty) order by l.line_no) from dpg_txn.rfq_line l where l.rfq_id = rid);
  insert into dpg_txn.access_grant (principal_id, subject_kind, subject_id) values (pid, 'rfq', rid);
  insert into dpg_txn.attempt (operation, key_hash, principal_id, attempt_id, origin, request_hash, subject_kind, subject_id, submitted_lines)
    values ('rfq.submit', kh, pid, att, org, rh, 'rfq', rid, snap);
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('rfq', rid, 'submitted', true, 'customer');
  return jsonb_build_object('ok', true, 'replayed', false, 'rfq', dpg_txn.rfq_view(rid), 'submittedLines', snap);
end
$fn$;


create table dpg_txn.purchase (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^DH-[0-9A-F]{10}$'),
  principal_id uuid not null references dpg_txn.principal (id),
  origin text not null check (origin in ('cart', 'buy_now', 'quote')),
  status text not null default 'new' check (status in ('new', 'processing', 'done', 'cancelled')),
  version integer not null default 0 check (version >= 0),
  revision integer not null default 1 check (revision >= 1),
  fees_state text not null default 'pending' check (fees_state in ('pending', 'confirmed', 'none')),
  payment_state text not null default 'not_requested' check (payment_state in ('not_requested', 'awaiting', 'recorded')),
  fulfilment_state text not null default 'not_started' check (fulfilment_state in ('not_started', 'in_progress', 'completed')),
  contact_name text not null check (char_length(contact_name) between 2 and 120),
  contact_phone text not null check (contact_phone ~ '^(\+?84|0)[0-9]{9,10}$'),
  contact_email text check (contact_email is null or char_length(contact_email) between 3 and 200),
  delivery_address text,
  note text check (note is null or char_length(note) <= 1500),
  terms_digest text not null check (terms_digest ~ '^[0-9a-f]{64}$'),
  merchandise_vnd bigint not null check (merchandise_vnd >= 0),
  voucher_vnd bigint not null check (voucher_vnd >= 0),
  net_vnd bigint not null check (net_vnd >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  discount_vnd bigint not null default 0 check (discount_vnd >= 0),
  source_rfq_id uuid unique references dpg_txn.rfq (id),
  constraint purchase_net_check check (net_vnd = merchandise_vnd - voucher_vnd - discount_vnd),
  constraint purchase_voucher_check check (voucher_vnd + discount_vnd <= merchandise_vnd and (source_rfq_id is null or voucher_vnd = 0))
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
  language sql security definer set search_path = pg_catalog, pg_temp as $fn$
  select dpg_txn.err('UNAVAILABLE')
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


create or replace function dpg_txn.trg_purchase_identity() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' then raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'purchase'; end if;
  if new.id <> old.id or new.code <> old.code or new.principal_id <> old.principal_id or new.origin <> old.origin
     or new.contact_name <> old.contact_name or new.contact_phone <> old.contact_phone or new.contact_email is distinct from old.contact_email
     or (old.delivery_address is not null and new.delivery_address is distinct from old.delivery_address) or new.note is distinct from old.note or new.created_at <> old.created_at
     or new.source_rfq_id is distinct from old.source_rfq_id
     -- the committed terms of revision 1 never change; a later revision lives in order_revision (customer consent only)
     or (new.revision = old.revision and (new.terms_digest <> old.terms_digest or new.merchandise_vnd <> old.merchandise_vnd or new.voucher_vnd <> old.voucher_vnd or new.discount_vnd <> old.discount_vnd or new.net_vnd <> old.net_vnd))
     or new.revision < old.revision then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'purchase';
  end if;
  return new;
end
$fn$;

create table dpg_txn.order_fee (
  purchase_id uuid not null references dpg_txn.purchase (id),
  revision integer not null check (revision >= 1),
  fees_vnd bigint not null check (fees_vnd >= 0),
  staff_ref text not null check (char_length(staff_ref) between 1 and 64),
  created_at timestamptz not null default clock_timestamp(),
  primary key (purchase_id, revision)
);
create table dpg_txn.payment_instruction (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references dpg_txn.purchase (id),
  method text not null check (method = 'transfer'),
  state text not null default 'open' check (state in ('open', 'voided')),
  staff_ref text not null check (char_length(staff_ref) between 1 and 64),
  created_at timestamptz not null default clock_timestamp(),
  voided_at timestamptz,
  check ((state = 'voided') = (voided_at is not null))
);
create unique index payment_instruction_one_open on dpg_txn.payment_instruction (purchase_id) where state = 'open';
create table dpg_txn.payment_record (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references dpg_txn.purchase (id),
  method text not null check (method in ('cod', 'transfer')),
  amount_vnd bigint not null check (amount_vnd >= 1),
  proof_ref text not null check (char_length(btrim(proof_ref)) between 1 and 200),
  instruction_id uuid references dpg_txn.payment_instruction (id),
  staff_ref text not null check (char_length(staff_ref) between 1 and 64),
  created_at timestamptz not null default clock_timestamp()
);
create table dpg_txn.fulfilment_event (
  id bigint generated always as identity primary key,
  purchase_id uuid not null references dpg_txn.purchase (id),
  state text not null check (state in ('in_progress', 'completed')),
  note text check (note is null or char_length(note) <= 1000),
  staff_ref text not null check (char_length(staff_ref) between 1 and 64),
  created_at timestamptz not null default clock_timestamp()
);
create table dpg_txn.quote_version (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references dpg_txn.rfq (id),
  version integer not null check (version >= 1),
  state text not null default 'issued' check (state in ('issued', 'replaced', 'withdrawn', 'declined', 'accepted')),
  discount_vnd bigint not null default 0 check (discount_vnd >= 0),
  fees_state text not null check (fees_state in ('none', 'confirmed')),
  fees_vnd bigint check ((fees_state = 'none' and fees_vnd is null) or (fees_state = 'confirmed' and fees_vnd >= 0)),
  terms text not null check (char_length(btrim(terms)) between 1 and 4000),
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  staff_ref text not null check (char_length(staff_ref) between 1 and 64),
  unique (rfq_id, version),
  check (expires_at is null or expires_at > issued_at)
);
create unique index quote_version_one_issued on dpg_txn.quote_version (rfq_id) where state = 'issued';   -- 0..1 accept-enabled version, even under races
create table dpg_txn.quote_version_line (
  version_id uuid not null references dpg_txn.quote_version (id),
  line_no integer not null check (line_no >= 1),
  sku_id bigint not null,
  brand text not null,
  mfr_code text not null,
  product_key text,
  name text not null,
  option_label text,
  qty integer not null check (qty between 1 and 99),
  unit_vnd bigint not null check (unit_vnd >= 1),
  primary key (version_id, line_no),
  unique (version_id, sku_id)
);
create table dpg_txn.quote_acceptance (
  rfq_id uuid primary key references dpg_txn.rfq (id),
  version_id uuid not null unique references dpg_txn.quote_version (id),
  order_id uuid not null unique references dpg_txn.purchase (id),
  via text not null check (via in ('customer', 'staff')),
  evidence jsonb,
  staff_ref text check (staff_ref is null or char_length(staff_ref) <= 64),
  created_at timestamptz not null default clock_timestamp(),
  check ((via = 'staff') = (evidence is not null))
);
create table dpg_txn.change_request (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references dpg_txn.purchase (id),
  ref text not null check (ref ~ '^CR-[0-9A-F]{8}$'),
  kind text not null check (kind in ('cancel', 'change')),
  state text not null default 'requested' check (state in ('requested', 'rejected', 'cancel_accepted', 'proposed', 'consented', 'declined')),
  message text check (message is null or char_length(message) <= 1500),
  proposal jsonb,
  proposal_digest text check (proposal_digest is null or proposal_digest ~ '^[0-9a-f]{64}$'),
  principal_id uuid not null references dpg_txn.principal (id),
  staff_ref text check (staff_ref is null or char_length(staff_ref) <= 64),
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  unique (purchase_id, ref)
);
create table dpg_txn.order_revision (
  purchase_id uuid not null references dpg_txn.purchase (id),
  revision integer not null check (revision >= 2),
  terms jsonb not null,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  change_ref text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (purchase_id, revision)
);

-- Append-only rows never change; quote versions, instructions and change requests only move their state (never their content).
create trigger order_fee_immutable before update or delete on dpg_txn.order_fee for each row execute function dpg_txn.trg_immutable();
create trigger payment_record_immutable before update or delete on dpg_txn.payment_record for each row execute function dpg_txn.trg_immutable();
create trigger fulfilment_event_immutable before update or delete on dpg_txn.fulfilment_event for each row execute function dpg_txn.trg_immutable();
create trigger quote_version_line_immutable before update or delete on dpg_txn.quote_version_line for each row execute function dpg_txn.trg_immutable();
create trigger quote_acceptance_immutable before update or delete on dpg_txn.quote_acceptance for each row execute function dpg_txn.trg_immutable();
create trigger order_revision_immutable before update or delete on dpg_txn.order_revision for each row execute function dpg_txn.trg_immutable();
create function dpg_txn.trg_quote_version_state() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' or new.id <> old.id or new.rfq_id <> old.rfq_id or new.version <> old.version or new.discount_vnd <> old.discount_vnd or new.fees_state <> old.fees_state
     or new.fees_vnd is distinct from old.fees_vnd or new.terms <> old.terms or new.issued_at <> old.issued_at or new.expires_at is distinct from old.expires_at or new.staff_ref <> old.staff_ref
     or (old.state <> 'issued' and new.state <> old.state) then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'quote_version';
  end if;
  return new;
end
$fn$;
create trigger quote_version_state before update or delete on dpg_txn.quote_version for each row execute function dpg_txn.trg_quote_version_state();
create function dpg_txn.trg_instruction_state() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' or new.id <> old.id or new.purchase_id <> old.purchase_id or new.method <> old.method or new.staff_ref <> old.staff_ref or new.created_at <> old.created_at or (old.state = 'voided' and new.state <> 'voided') then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'payment_instruction';
  end if;
  return new;
end
$fn$;
create trigger payment_instruction_state before update or delete on dpg_txn.payment_instruction for each row execute function dpg_txn.trg_instruction_state();
create function dpg_txn.trg_change_request_state() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
begin
  if tg_op = 'DELETE' or new.id <> old.id or new.purchase_id <> old.purchase_id or new.ref <> old.ref or new.kind <> old.kind or new.message is distinct from old.message
     or new.principal_id <> old.principal_id or new.created_at <> old.created_at or old.state in ('rejected', 'cancel_accepted', 'consented', 'declined') then
    raise exception using message = 'DPG_TXN_IMMUTABLE', detail = 'change_request';
  end if;
  return new;
end
$fn$;
create trigger change_request_state before update or delete on dpg_txn.change_request for each row execute function dpg_txn.trg_change_request_state();

alter table dpg_txn.order_fee enable row level security;
alter table dpg_txn.payment_instruction enable row level security;
alter table dpg_txn.payment_record enable row level security;
alter table dpg_txn.fulfilment_event enable row level security;
alter table dpg_txn.quote_version enable row level security;
alter table dpg_txn.quote_version_line enable row level security;
alter table dpg_txn.quote_acceptance enable row level security;
alter table dpg_txn.change_request enable row level security;
alter table dpg_txn.order_revision enable row level security;
revoke all on dpg_txn.order_fee, dpg_txn.payment_instruction, dpg_txn.payment_record, dpg_txn.fulfilment_event, dpg_txn.quote_version, dpg_txn.quote_version_line,
  dpg_txn.quote_acceptance, dpg_txn.change_request, dpg_txn.order_revision from public;


create function dpg_txn.iso(p_t timestamptz) returns text language sql immutable set search_path = pg_catalog, pg_temp as $fn$
  select case when p_t is null then null else to_char(p_t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$fn$;

-- Idempotency ledger gate for the customer actions (same rules as order_submit): authority before replay, one attempt = one key.
create function dpg_txn.ledger_begin(p_op text, p_pid uuid, p_key text, p_att text, p_rh text) returns jsonb
  language plpgsql volatile set search_path = pg_catalog, pg_temp as $fn$
declare kh bytea := sha256(convert_to(p_key, 'UTF8')); led dpg_txn.attempt; bound dpg_txn.attempt;
begin
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:attempt:' || p_pid::text || ':' || p_op || ':' || p_att, 0));
  perform pg_advisory_xact_lock(hashtextextended('dpg_txn:key:' || p_op || ':' || encode(kh, 'hex'), 0));
  select * into led from dpg_txn.attempt a where a.operation = p_op and a.key_hash = kh;
  if found then
    if led.principal_id <> p_pid or not dpg_txn.grant_active(p_pid, led.subject_kind, led.subject_id) then return jsonb_build_object('s', 'deny'); end if;
    if led.request_hash <> p_rh then return jsonb_build_object('s', 'reused'); end if;
    return jsonb_build_object('s', 'replay', 'kind', led.subject_kind, 'id', led.subject_id, 'meta', led.submitted_lines);
  end if;
  select * into bound from dpg_txn.attempt a where a.operation = p_op and a.principal_id = p_pid and a.attempt_id = p_att;
  if found then return jsonb_build_object('s', 'mismatch'); end if;
  return jsonb_build_object('s', 'new', 'kh', encode(kh, 'hex'));
end
$fn$;
create function dpg_txn.ledger_commit(p_op text, p_kh text, p_pid uuid, p_att text, p_rh text, p_kind text, p_id uuid, p_meta jsonb default '[]'::jsonb) returns void
  language sql volatile set search_path = pg_catalog, pg_temp as $fn$
  insert into dpg_txn.attempt (operation, key_hash, principal_id, attempt_id, origin, request_hash, subject_kind, subject_id, submitted_lines)
  values (p_op, decode(p_kh, 'hex'), p_pid, p_att, 'customer_action', p_rh, p_kind, p_id, p_meta)
$fn$;
create function dpg_txn.ledger_refusal(p_state text) returns jsonb language sql immutable set search_path = pg_catalog, pg_temp as $fn$
  select case p_state when 'deny' then dpg_txn.err('ATTEMPT_RECOVERY_REQUIRED') when 'reused' then dpg_txn.err('IDEMPOTENCY_KEY_REUSED') else dpg_txn.err('ATTEMPT_KEY_MISMATCH') end
$fn$;

-- payable = net + confirmed fees; null while fees are pending (no payment instruction can exist, CM-08)
create function dpg_txn.order_terms(p_order uuid) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select case when o.revision = 1 then jsonb_build_object(
      'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'brand', l.brand, 'name', l.name, 'finish', l.option_label, 'qty', l.qty,
                 'unitSellingVnd', l.unit_vnd, 'unitListVnd', l.list_vnd, 'unitVoucherVnd', l.unit_voucher_vnd)) order by l.line_no) from dpg_txn.purchase_line l where l.purchase_id = o.id), '[]'::jsonb),
      'merchandiseVnd', o.merchandise_vnd, 'voucherVnd', o.voucher_vnd, 'discountVnd', o.discount_vnd, 'netVnd', o.net_vnd)
    else (select r.terms - 'feesState' - 'feesVnd' from dpg_txn.order_revision r where r.purchase_id = o.id and r.revision = o.revision) end
  from dpg_txn.purchase o where o.id = p_order
$fn$;

create or replace function dpg_txn.order_view(p_order uuid) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select t.terms || jsonb_build_object(
    'code', o.code, 'kind', 'order', 'status', o.status, 'origin', case when o.source_rfq_id is null then 'retail' else 'quote' end,
    'fees', jsonb_strip_nulls(jsonb_build_object('state', o.fees_state, 'vnd', (select f.fees_vnd from dpg_txn.order_fee f where f.purchase_id = o.id and f.revision = o.revision))),
    'payableVnd', case when o.fees_state = 'pending' then null
                       else (t.terms ->> 'netVnd')::bigint + coalesce((select f.fees_vnd from dpg_txn.order_fee f where f.purchase_id = o.id and f.revision = o.revision), 0) end,
    'createdAt', dpg_txn.iso(o.created_at), 'revision', o.revision, 'payment', o.payment_state, 'fulfilment', o.fulfilment_state,
    'paymentInstruction', (select jsonb_build_object('method', i.method, 'issuedAt', dpg_txn.iso(i.created_at)) from dpg_txn.payment_instruction i where i.purchase_id = o.id and i.state = 'open'),
    'changeRequests', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', c.ref, 'kind', c.kind, 'state', c.state, 'createdAt', dpg_txn.iso(c.created_at),
                 'proposal', case when c.proposal is null then null else c.proposal || jsonb_build_object('termsDigest', c.proposal_digest) end)) order by c.created_at, c.ref)
               from dpg_txn.change_request c where c.purchase_id = o.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', dpg_txn.iso(e.created_at)) order by e.id)
               from dpg_txn.event e where e.subject_kind = 'order' and e.subject_id = o.id and e.customer_visible), '[]'::jsonb))
  from dpg_txn.purchase o, lateral (select dpg_txn.order_terms(o.id) as terms) t where o.id = p_order
$fn$;

create function dpg_txn.quote_versions(p_rfq uuid, p_for_staff boolean) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
      'version', v.version,
      'state', case when v.state = 'issued' and v.expires_at is not null and v.expires_at <= clock_timestamp() then 'expired' else v.state end,   -- expiry is DERIVED from the clock, never stored
      'issuedAt', dpg_txn.iso(v.issued_at), 'expiresAt', dpg_txn.iso(v.expires_at),
      'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'brand', l.brand, 'name', l.name, 'finish', l.option_label, 'qty', l.qty, 'unitVnd', l.unit_vnd)) order by l.line_no)
                from dpg_txn.quote_version_line l where l.version_id = v.id),
      'subtotalVnd', (select sum(l.unit_vnd * l.qty) from dpg_txn.quote_version_line l where l.version_id = v.id), 'discountVnd', v.discount_vnd,
      'fees', jsonb_strip_nulls(jsonb_build_object('state', v.fees_state, 'vnd', v.fees_vnd)),
      'totalVnd', (select sum(l.unit_vnd * l.qty) from dpg_txn.quote_version_line l where l.version_id = v.id) - v.discount_vnd + coalesce(v.fees_vnd, 0),
      'terms', v.terms) order by v.version), '[]'::jsonb)
  from dpg_txn.quote_version v where v.rfq_id = p_rfq
$fn$;

create or replace function dpg_txn.rfq_view(p_rfq uuid) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object(
    'code', r.code, 'status', r.status, 'createdAt', dpg_txn.iso(r.created_at),
    'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('sku', l.sku_id::text, 'code', l.mfr_code, 'brand', l.brand, 'name', l.name,
                'finish', l.option_label, 'qty', l.qty, 'desiredUnitVnd', l.desired_unit_vnd)) order by l.line_no) from dpg_txn.rfq_line l where l.rfq_id = r.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', dpg_txn.iso(e.created_at)) order by e.id)
              from dpg_txn.event e where e.subject_kind = 'rfq' and e.subject_id = r.id and e.customer_visible), '[]'::jsonb),
    'currentVersion', (select v.version from dpg_txn.quote_version v where v.rfq_id = r.id and v.state = 'issued' and (v.expires_at is null or v.expires_at > clock_timestamp())),
    'versions', dpg_txn.quote_versions(r.id, false),
    'offer', case when exists (select 1 from dpg_txn.quote_acceptance a where a.rfq_id = r.id) then 'accepted'
                  when exists (select 1 from dpg_txn.quote_version v where v.rfq_id = r.id and v.state = 'issued') then 'quoted'
                  when exists (select 1 from dpg_txn.quote_version v where v.rfq_id = r.id and v.state = 'declined') then 'declined'
                  when exists (select 1 from dpg_txn.quote_version v where v.rfq_id = r.id) then 'closed' else 'none' end)
  from dpg_txn.rfq r where r.id = p_rfq
$fn$;

-- RFQ -> the single Order. Copies the exact version (lines, negotiated unit prices, discount, fees); NO voucher, NO retail recomputation (3.23, CM-13).
create function dpg_txn.convert_quote(p_rfq dpg_txn.rfq, p_version dpg_txn.quote_version, p_via text, p_evidence jsonb, p_staff text) returns uuid
  language plpgsql volatile set search_path = pg_catalog, pg_temp as $fn$
declare oid uuid; ocode text; tries integer := 0; sub bigint; net bigint;
begin
  select sum(unit_vnd * qty) into sub from dpg_txn.quote_version_line where version_id = p_version.id;
  net := sub - p_version.discount_vnd;
  loop
    ocode := 'DH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    insert into dpg_txn.purchase (code, principal_id, origin, contact_name, contact_phone, contact_email, delivery_address, note, terms_digest, merchandise_vnd, voucher_vnd, discount_vnd, net_vnd, fees_state, source_rfq_id)
      values (ocode, p_rfq.principal_id, 'quote', p_rfq.contact_name, p_rfq.contact_phone, p_rfq.contact_email, null, p_rfq.note,
              encode(sha256(convert_to('quote|' || p_version.id::text, 'UTF8')), 'hex'), sub, 0, p_version.discount_vnd, net, case p_version.fees_state when 'confirmed' then 'confirmed' else 'none' end, p_rfq.id)
      on conflict (code) do nothing returning id into oid;
    exit when oid is not null;
    tries := tries + 1;
    if tries > 5 then raise exception using message = 'DPG_TXN_INTERNAL'; end if;
  end loop;
  insert into dpg_txn.purchase_line (purchase_id, line_no, sku_id, brand, mfr_code, product_key, name, option_label, qty, unit_vnd, list_vnd, unit_voucher_vnd)
    select oid, l.line_no, l.sku_id, l.brand, l.mfr_code, l.product_key, l.name, l.option_label, l.qty, l.unit_vnd, null, 0 from dpg_txn.quote_version_line l where l.version_id = p_version.id;
  if p_version.fees_state = 'confirmed' then insert into dpg_txn.order_fee (purchase_id, revision, fees_vnd, staff_ref) values (oid, 1, p_version.fees_vnd, coalesce(p_staff, 'customer-accept')); end if;
  insert into dpg_txn.access_grant (principal_id, subject_kind, subject_id) values (p_rfq.principal_id, 'order', oid) on conflict do nothing;
  insert into dpg_txn.quote_acceptance (rfq_id, version_id, order_id, via, evidence, staff_ref) values (p_rfq.id, p_version.id, oid, p_via, p_evidence, p_staff);
  update dpg_txn.quote_version set state = 'accepted' where id = p_version.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('rfq', p_rfq.id, 'quote_accepted', true, case when p_via = 'staff' then 'staff' else 'customer' end, p_staff);
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('order', oid, 'order_from_quote', true, 'system');
  return oid;
end
$fn$;

-- ------------------------------------------------------------------ customer: COM-07 (replaced), COM-08, COM-09, COM-10, COM-11
create or replace function dpg_txn.rfq_read(p_token_hash bytea, p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; rid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_code is null or p_code !~ '^BG-[0-9A-F]{10}$' then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  select r.id into rid from dpg_txn.rfq r where r.code = p_code and dpg_txn.grant_active(pid, 'rfq', r.id);
  if rid is null then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  return jsonb_build_object('ok', true, 'rfq', dpg_txn.rfq_view(rid));
end
$fn$;

-- accept (accept=true) or decline (accept=false) ONE version; SEQ-ACCEPT: authorize -> RFQ row lock -> current grant -> receipt replay -> new-action guards (clock_timestamp()) -> single commit
create function dpg_txn.quote_decide(p_token_hash bytea, p_key text, p_code text, p_version integer, p_accept boolean) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; r dpg_txn.rfq; v dpg_txn.quote_version; op text := (case when p_accept then 'quote.accept' else 'quote.decline' end); att text; rh text; l jsonb; oid uuid;
begin
  select mode into g from dpg_txn.gate for share;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then return dpg_txn.err('INVALID_IDEMPOTENCY_KEY'); end if;
  if p_code is null or p_code !~ '^BG-[0-9A-F]{10}$' or p_version is null or p_version < 1 then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;                     -- the RFQ row lock every mutation of the offer takes first
  if not found or not dpg_txn.grant_active(pid, 'rfq', r.id) then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  att := 'act-' || encode(sha256(convert_to(p_key, 'UTF8')), 'hex');                   -- the key IS the attempt: one key, one action
  rh := encode(sha256(convert_to(op || '|' || p_code || '|' || p_version, 'UTF8')), 'hex');
  l := dpg_txn.ledger_begin(op, pid, p_key, att, rh);
  if l ->> 's' = 'replay' then
    if p_accept then return jsonb_build_object('ok', true, 'replayed', true, 'order', dpg_txn.order_view((select order_id from dpg_txn.quote_acceptance where rfq_id = r.id))); end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'rfq', dpg_txn.rfq_view(r.id));
  elsif l ->> 's' <> 'new' then return dpg_txn.ledger_refusal(l ->> 's'); end if;
  select * into v from dpg_txn.quote_version where rfq_id = r.id and version = p_version;
  if not found then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  if exists (select 1 from dpg_txn.quote_acceptance a where a.rfq_id = r.id) then
    return dpg_txn.err(case when v.state = 'accepted' then 'OFFER_ACCEPTED' else 'RFQ_CLOSED' end);
  end if;
  if v.state <> 'issued' then
    return dpg_txn.err(case v.state when 'replaced' then 'OFFER_REPLACED' when 'withdrawn' then 'OFFER_WITHDRAWN' when 'declined' then 'OFFER_DECLINED' else 'OFFER_ACCEPTED' end);
  end if;
  if v.expires_at is not null and v.expires_at <= clock_timestamp() then return dpg_txn.err('OFFER_EXPIRED'); end if;
  if p_accept then
    oid := dpg_txn.convert_quote(r, v, 'customer', null, null);
    perform dpg_txn.ledger_commit(op, l ->> 'kh', pid, att, rh, 'order', oid);
    return jsonb_build_object('ok', true, 'replayed', false, 'order', dpg_txn.order_view(oid));
  end if;
  update dpg_txn.quote_version set state = 'declined' where id = v.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('rfq', r.id, 'quote_declined', true, 'customer');
  perform dpg_txn.ledger_commit(op, l ->> 'kh', pid, att, rh, 'rfq', r.id);
  return jsonb_build_object('ok', true, 'replayed', false, 'rfq', dpg_txn.rfq_view(r.id));
end
$fn$;

create function dpg_txn.order_for_rfq(p_token_hash bytea, p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; rid uuid; oid uuid;
begin
  select mode into g from dpg_txn.gate;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_code is null or p_code !~ '^BG-[0-9A-F]{10}$' then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  select r.id into rid from dpg_txn.rfq r where r.code = p_code and dpg_txn.grant_active(pid, 'rfq', r.id);
  if rid is null then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  select a.order_id into oid from dpg_txn.quote_acceptance a where a.rfq_id = rid;
  if oid is null then return dpg_txn.err('NOT_CONVERTED'); end if;
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(oid));
end
$fn$;

create function dpg_txn.rfq_adjust(p_token_hash bytea, p_key text, p_ip_hash text, p_code text, p_message text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; r dpg_txn.rfq; att text; rh text; l jsonb; msg text := btrim(coalesce(p_message, ''));
begin
  select mode into g from dpg_txn.gate for share;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then return dpg_txn.err('INVALID_IDEMPOTENCY_KEY'); end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then return dpg_txn.err('INTERNAL_ERROR'); end if;
  if p_code is null or p_code !~ '^BG-[0-9A-F]{10}$' then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  if char_length(msg) not between 1 and 1500 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"message","code":"RANGE"}]}'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;
  if not found or not dpg_txn.grant_active(pid, 'rfq', r.id) then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  att := 'adj-' || encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  rh := encode(sha256(convert_to('rfq.adjust|' || p_code || '|' || msg, 'UTF8')), 'hex');
  l := dpg_txn.ledger_begin('rfq.adjust', pid, p_key, att, rh);
  if l ->> 's' = 'replay' then return jsonb_build_object('ok', true, 'replayed', true, 'rfq', dpg_txn.rfq_view(r.id));
  elsif l ->> 's' <> 'new' then return dpg_txn.ledger_refusal(l ->> 's'); end if;
  if exists (select 1 from dpg_txn.quote_acceptance a where a.rfq_id = r.id) then return dpg_txn.err('RFQ_CLOSED'); end if;
  if not dpg_txn.rate_take('ip', p_ip_hash, interval '10 minutes', 8) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":600}'); end if;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor) values ('rfq', r.id, 'adjustment_requested', true, msg, 'customer');   -- history only: the issued version is untouched
  perform dpg_txn.ledger_commit('rfq.adjust', l ->> 'kh', pid, att, rh, 'rfq', r.id);
  return jsonb_build_object('ok', true, 'replayed', false, 'rfq', dpg_txn.rfq_view(r.id));
end
$fn$;

-- ------------------------------------------------------------------ change / cancel requests (COM-12) and the exact-terms decision (COM-13)
create function dpg_txn.change_request_view(p_cr uuid) returns jsonb
  language sql stable set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_strip_nulls(jsonb_build_object('ref', c.ref, 'kind', c.kind, 'state', c.state, 'createdAt', dpg_txn.iso(c.created_at),
         'proposal', case when c.proposal is null then null else c.proposal || jsonb_build_object('termsDigest', c.proposal_digest) end))
  from dpg_txn.change_request c where c.id = p_cr
$fn$;

create function dpg_txn.order_change_request(p_token_hash bytea, p_key text, p_ip_hash text, p_code text, p_kind text, p_message text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; o dpg_txn.purchase; att text; rh text; l jsonb; msg text := btrim(coalesce(p_message, '')); cid uuid; cref text;
begin
  select mode into g from dpg_txn.gate for share;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then return dpg_txn.err('INVALID_IDEMPOTENCY_KEY'); end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then return dpg_txn.err('INTERNAL_ERROR'); end if;
  if p_code is null or p_code !~ '^DH-[0-9A-F]{10}$' then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  if p_kind is null or p_kind not in ('cancel', 'change') or char_length(msg) > 1500 or (p_kind = 'change' and char_length(msg) = 0) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"kind","code":"ENUM"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;                -- the ORDER row lock
  if not found or not dpg_txn.grant_active(pid, 'order', o.id) then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  att := 'chg-' || encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  rh := encode(sha256(convert_to('order.change|' || p_code || '|' || p_kind || '|' || msg, 'UTF8')), 'hex');
  l := dpg_txn.ledger_begin('order.change', pid, p_key, att, rh);
  if l ->> 's' = 'replay' then
    return jsonb_build_object('ok', true, 'replayed', true, 'order', dpg_txn.order_view(o.id), 'changeRequest', dpg_txn.change_request_view((select c.id from dpg_txn.change_request c where c.purchase_id = o.id and c.ref = (l #>> '{meta,ref}'))));
  elsif l ->> 's' <> 'new' then return dpg_txn.ledger_refusal(l ->> 's'); end if;
  if o.status = 'cancelled' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;      -- a request records a wish; nothing is changed or deleted
  if not dpg_txn.rate_take('ip', p_ip_hash, interval '10 minutes', 8) then return dpg_txn.err('RATE_LIMITED', '{"retryAfter":600}'); end if;
  loop
    cref := 'CR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    insert into dpg_txn.change_request (purchase_id, ref, kind, message, principal_id) values (o.id, cref, p_kind, nullif(msg, ''), pid) on conflict (purchase_id, ref) do nothing returning id into cid;
    exit when cid is not null;
  end loop;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor) values ('order', o.id, 'change_requested', true, nullif(msg, ''), 'customer');
  perform dpg_txn.ledger_commit('order.change', l ->> 'kh', pid, att, rh, 'order', o.id, jsonb_build_object('ref', cref));
  return jsonb_build_object('ok', true, 'replayed', false, 'order', dpg_txn.order_view(o.id), 'changeRequest', dpg_txn.change_request_view(cid));
end
$fn$;

create function dpg_txn.order_change_decision(p_token_hash bytea, p_key text, p_code text, p_ref text, p_decision text, p_digest text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare g text; pid uuid; o dpg_txn.purchase; c dpg_txn.change_request; att text; rh text; l jsonb; r integer; terms jsonb; inst dpg_txn.payment_instruction;
begin
  select mode into g from dpg_txn.gate for share;
  if g is distinct from 'v2' then return dpg_txn.err('UNAVAILABLE'); end if;
  pid := dpg_txn.principal_of(p_token_hash);
  if pid is null then return dpg_txn.err('SESSION_REQUIRED'); end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then return dpg_txn.err('INVALID_IDEMPOTENCY_KEY'); end if;
  if p_code is null or p_code !~ '^DH-[0-9A-F]{10}$' or p_ref is null or p_ref !~ '^CR-[0-9A-F]{8}$' then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  if p_decision is null or p_decision not in ('consent', 'decline') or (p_decision = 'consent' and (p_digest is null or p_digest !~ '^[0-9a-f]{64}$')) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"termsDigest","code":"REQUIRED"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found or not dpg_txn.grant_active(pid, 'order', o.id) then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  att := 'dec-' || encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  rh := encode(sha256(convert_to('order.consent|' || p_code || '|' || p_ref || '|' || p_decision || '|' || coalesce(p_digest, ''), 'UTF8')), 'hex');
  l := dpg_txn.ledger_begin('order.consent', pid, p_key, att, rh);
  if l ->> 's' = 'replay' then
    return jsonb_build_object('ok', true, 'replayed', true, 'order', dpg_txn.order_view(o.id), 'changeRequest', dpg_txn.change_request_view((select x.id from dpg_txn.change_request x where x.purchase_id = o.id and x.ref = p_ref)));
  elsif l ->> 's' <> 'new' then return dpg_txn.ledger_refusal(l ->> 's'); end if;
  select * into c from dpg_txn.change_request where purchase_id = o.id and ref = p_ref for update;
  if not found then return dpg_txn.err('NOT_FOUND_OR_DENIED'); end if;
  if c.state <> 'proposed' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  if o.status not in ('new', 'processing') or o.fulfilment_state <> 'not_started' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;   -- re-checked at the decision
  if p_decision = 'consent' and p_digest <> c.proposal_digest then return dpg_txn.err('CONSENT_STALE'); end if;                          -- staff re-proposed meanwhile: nothing changes
  if p_decision = 'decline' then
    update dpg_txn.change_request set state = 'declined', resolved_at = clock_timestamp() where id = c.id;
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('order', o.id, 'change_declined', true, 'customer');
  else
    r := o.revision + 1;
    terms := c.proposal - 'payableVnd' || jsonb_build_object('feesState', c.proposal #>> '{fees,state}', 'feesVnd', c.proposal #> '{fees,vnd}') - 'fees';
    insert into dpg_txn.order_revision (purchase_id, revision, terms, digest, change_ref) values (o.id, r, terms, c.proposal_digest, c.ref);   -- a NEW immutable revision; earlier ones stay readable
    if c.proposal #>> '{fees,state}' = 'confirmed' then insert into dpg_txn.order_fee (purchase_id, revision, fees_vnd, staff_ref) values (o.id, r, (c.proposal #>> '{fees,vnd}')::bigint, coalesce(c.staff_ref, 'consent')); end if;
    for inst in select * from dpg_txn.payment_instruction where purchase_id = o.id and state = 'open' loop      -- an instruction of the previous revision is void; no refund, nothing automatic
      update dpg_txn.payment_instruction set state = 'voided', voided_at = clock_timestamp() where id = inst.id;
      insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('order', o.id, 'payment_instruction_voided', true, 'system');
    end loop;
    update dpg_txn.purchase set revision = r, fees_state = c.proposal #>> '{fees,state}', payment_state = case when payment_state = 'awaiting' then 'not_requested' else payment_state end,
           version = version + 1, updated_at = clock_timestamp() where id = o.id;
    update dpg_txn.change_request set state = 'consented', resolved_at = clock_timestamp() where id = c.id;
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor) values ('order', o.id, 'change_consented', true, 'customer');
  end if;
  perform dpg_txn.ledger_commit('order.consent', l ->> 'kh', pid, att, rh, 'order', o.id, jsonb_build_object('ref', c.ref));
  return jsonb_build_object('ok', true, 'replayed', false, 'order', dpg_txn.order_view(o.id), 'changeRequest', dpg_txn.change_request_view(c.id));
end
$fn$;

-- ------------------------------------------------------------------ staff: orders (ADM-COM-01 slice for dpg_txn orders, -02, -03, -04, -11)
-- Role permission is checked by the Admin API before the call; every function takes the optimistic version and a staff reference; contact values are staff-visible only.
create function dpg_txn.admin_order_list(p_status text, p_limit integer, p_offset integer) returns jsonb
  language sql stable security definer set search_path = pg_catalog, pg_temp as $fn$
  select jsonb_build_object('ok', true, 'total', (select count(*) from dpg_txn.purchase o where p_status is null or o.status = p_status),
    'items', coalesce((select jsonb_agg(x.j order by x.created_at desc, x.id) from (
      select o.id, o.created_at, jsonb_build_object('code', o.code, 'status', o.status, 'version', o.version, 'origin', case when o.source_rfq_id is null then 'retail' else 'quote' end,
             'customerName', o.contact_name, 'customerPhone', o.contact_phone, 'netVnd', (dpg_txn.order_terms(o.id) ->> 'netVnd')::bigint, 'fees', o.fees_state, 'payment', o.payment_state, 'fulfilment', o.fulfilment_state,
             'openChangeRequests', (select count(*) from dpg_txn.change_request c where c.purchase_id = o.id and c.state in ('requested', 'proposed')), 'createdAt', dpg_txn.iso(o.created_at)) j
      from dpg_txn.purchase o where p_status is null or o.status = p_status order by o.created_at desc, o.id
      limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb))
$fn$;

create function dpg_txn.admin_order_get(p_code text) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase;
begin
  select * into o from dpg_txn.purchase where code = p_code;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id) || jsonb_build_object('version', o.version,
    'contact', jsonb_strip_nulls(jsonb_build_object('name', o.contact_name, 'phone', o.contact_phone, 'email', o.contact_email, 'address', o.delivery_address, 'note', o.note)),
    'updatedAt', dpg_txn.iso(o.updated_at),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', p.method, 'amountVnd', p.amount_vnd, 'proofRef', p.proof_ref, 'at', dpg_txn.iso(p.created_at), 'staff', p.staff_ref) order by p.created_at) from dpg_txn.payment_record p where p.purchase_id = o.id), '[]'::jsonb),
    'fulfilments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('state', f.state, 'note', f.note, 'at', dpg_txn.iso(f.created_at), 'staff', f.staff_ref)) order by f.id) from dpg_txn.fulfilment_event f where f.purchase_id = o.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', c.ref, 'kind', c.kind, 'state', c.state, 'message', c.message, 'createdAt', dpg_txn.iso(c.created_at),
                 'proposal', case when c.proposal is null then null else c.proposal || jsonb_build_object('termsDigest', c.proposal_digest) end)) order by c.created_at, c.ref) from dpg_txn.change_request c where c.purchase_id = o.id), '[]'::jsonb),
    'staffHistory', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('kind', e.kind, 'customerVisible', e.customer_visible, 'actor', e.actor, 'detail', e.detail, 'at', dpg_txn.iso(e.created_at))) order by e.id)
                from dpg_txn.event e where e.subject_kind = 'order' and e.subject_id = o.id), '[]'::jsonb)));
end
$fn$;

create function dpg_txn.admin_order_set_status(p_code text, p_status text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; ok boolean;
begin
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  ok := (o.status = 'new' and p_status in ('processing', 'cancelled')) or (o.status = 'processing' and p_status in ('done', 'cancelled'));
  if not ok then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"status","code":"ENUM"}]}'); end if;
  if p_status = 'cancelled' then
    update dpg_txn.payment_instruction set state = 'voided', voided_at = clock_timestamp() where purchase_id = o.id and state = 'open';   -- a cancel voids an open instruction; no refund exists anywhere
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) select 'order', o.id, 'payment_instruction_voided', true, 'staff', left(p_staff, 64) where o.payment_state = 'awaiting';
  end if;
  update dpg_txn.purchase set status = p_status, version = version + 1, updated_at = clock_timestamp(), payment_state = case when p_status = 'cancelled' and payment_state = 'awaiting' then 'not_requested' else payment_state end where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'status_changed', true, p_status, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'status', p_status, 'version', o.version + 1);
end
$fn$;

create function dpg_txn.admin_order_add_note(p_code text, p_note text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase;
begin
  if p_note is null or char_length(btrim(p_note)) not between 1 and 1500 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"note","code":"RANGE"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  update dpg_txn.purchase set version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'internal_note', false, btrim(p_note), 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'version', o.version + 1);
end
$fn$;

-- the delivery address of a quote-converted order is recorded by staff once (a recorded address never changes in place)
create function dpg_txn.admin_order_record_details(p_code text, p_address text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; a text := btrim(coalesce(p_address, ''));
begin
  if char_length(a) not between 5 and 300 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"address","code":"RANGE"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.delivery_address is not null then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  update dpg_txn.purchase set delivery_address = a, version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'internal_note', false, 'delivery address recorded', 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'version', o.version + 1);
end
$fn$;

create function dpg_txn.admin_order_confirm_fees(p_code text, p_fees_vnd bigint, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase;
begin
  if p_fees_vnd is null or p_fees_vnd < 0 or p_fees_vnd > 99999999999 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"feesVnd","code":"RANGE"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.status = 'cancelled' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  if o.fees_state <> 'pending' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;                   -- pending -> confirmed exactly once per revision; a voucher never discounts fees
  insert into dpg_txn.order_fee (purchase_id, revision, fees_vnd, staff_ref) values (o.id, o.revision, p_fees_vnd, left(p_staff, 64));
  update dpg_txn.purchase set fees_state = 'confirmed', version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'fees_confirmed', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'version', o.version + 1);
end
$fn$;

create function dpg_txn.admin_order_issue_instruction(p_code text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase;
begin
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.status = 'cancelled' then return dpg_txn.err('ORDER_CANCELLED'); end if;
  if o.fees_state not in ('confirmed') then return dpg_txn.err('COSTS_NOT_CONFIRMED'); end if;          -- "none" alone is not an explicit staff confirmation
  if o.delivery_address is null or char_length(btrim(o.delivery_address)) < 5 then return dpg_txn.err('FULFILMENT_DETAILS_INCOMPLETE'); end if;
  if o.payment_state <> 'not_requested' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  insert into dpg_txn.payment_instruction (purchase_id, method, staff_ref) values (o.id, 'transfer', left(p_staff, 64));
  update dpg_txn.purchase set payment_state = 'awaiting', version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'payment_instruction_issued', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'version', o.version + 1);
end
$fn$;

create function dpg_txn.admin_order_record_payment(p_code text, p_method text, p_amount_vnd bigint, p_proof_ref text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase; inst dpg_txn.payment_instruction;
begin
  if p_method is null or p_method not in ('cod', 'transfer') or p_amount_vnd is null or p_amount_vnd < 1 or p_proof_ref is null or char_length(btrim(p_proof_ref)) not between 1 and 200 then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"payment","code":"REQUIRED"}]}'); end if;               -- proof before paid
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.status = 'cancelled' or o.payment_state = 'recorded' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  if p_method = 'transfer' then
    select * into inst from dpg_txn.payment_instruction where purchase_id = o.id and state = 'open';
    if not found then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;                                                 -- a late or mismatching transfer is an authorized exception, never an automatic paid or refund
  end if;
  insert into dpg_txn.payment_record (purchase_id, method, amount_vnd, proof_ref, instruction_id, staff_ref) values (o.id, p_method, p_amount_vnd, btrim(p_proof_ref), inst.id, left(p_staff, 64));
  update dpg_txn.purchase set payment_state = 'recorded', version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'payment_recorded', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'version', o.version + 1);
end
$fn$;

create function dpg_txn.admin_order_record_fulfilment(p_code text, p_state text, p_note text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare o dpg_txn.purchase;
begin
  if p_state is null or p_state not in ('in_progress', 'completed') or char_length(coalesce(p_note, '')) > 1000 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"state","code":"ENUM"}]}'); end if;
  select * into o from dpg_txn.purchase where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if o.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if o.status = 'cancelled' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  insert into dpg_txn.fulfilment_event (purchase_id, state, note, staff_ref) values (o.id, p_state, nullif(btrim(coalesce(p_note, '')), ''), left(p_staff, 64));
  update dpg_txn.purchase set fulfilment_state = p_state, version = version + 1, updated_at = clock_timestamp() where id = o.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'fulfilment_recorded', true, 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'order', dpg_txn.order_view(o.id), 'version', o.version + 1);
end
$fn$;

-- ------------------------------------------------------------------ staff: RFQ quotes (ADM-COM-05/06/07/09) and change resolution (ADM-COM-10)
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
                from dpg_txn.event e where e.subject_kind = 'rfq' and e.subject_id = r.id), '[]'::jsonb),
    'versions', dpg_txn.quote_versions(r.id, true),
    'offer', (dpg_txn.rfq_view(r.id) ->> 'offer'),
    'orderCode', (select o.code from dpg_txn.quote_acceptance a join dpg_txn.purchase o on o.id = a.order_id where a.rfq_id = r.id)));
end
$fn$;

create function dpg_txn.admin_rfq_issue_version(p_code text, p_lines jsonb, p_discount_vnd bigint, p_fees_state text, p_fees_vnd bigint, p_expires_at timestamptz, p_terms text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq; ids bigint[]; n_in integer; n_found integer; sub bigint; v integer; vid uuid; prev dpg_txn.quote_version;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 20 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"RANGE"}]}'); end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'sku') is distinct from 'string' or (e ->> 'sku') !~ '^[1-9][0-9]{0,17}$'
        or jsonb_typeof(e -> 'qty') is distinct from 'number' or (e ->> 'qty') !~ '^[1-9][0-9]?$' or jsonb_typeof(e -> 'unitVnd') is distinct from 'number' or (e ->> 'unitVnd') !~ '^[1-9][0-9]{0,12}$') then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"TYPE"}]}'); end if;
  if p_discount_vnd is null or p_discount_vnd < 0 or p_fees_state is null or p_fees_state not in ('none', 'confirmed')                      -- a version with pending fees can never be issued (NC04)
     or (p_fees_state = 'none' and p_fees_vnd is not null) or (p_fees_state = 'confirmed' and (p_fees_vnd is null or p_fees_vnd < 0))
     or p_terms is null or char_length(btrim(p_terms)) not between 1 and 4000 or (p_expires_at is not null and p_expires_at <= clock_timestamp()) then
    return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"version","code":"RANGE"}]}'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if r.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if exists (select 1 from dpg_txn.quote_acceptance a where a.rfq_id = r.id) then return dpg_txn.err('RFQ_CLOSED'); end if;
  select count(*), count(distinct (e ->> 'sku')::bigint) into n_in, n_found from jsonb_array_elements(p_lines) e;
  if n_in <> n_found then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"lines","code":"DUPLICATE"}]}'); end if;
  ids := array(select (e ->> 'sku')::bigint from jsonb_array_elements(p_lines) e);
  select count(*) into n_found from dpg_catalog.public_option o where o.sku_id = any (ids) and o.market = 'VN';
  if n_found < n_in then return dpg_txn.err('PRODUCT_UNAVAILABLE'); end if;
  select sum((e ->> 'unitVnd')::bigint * (e ->> 'qty')::bigint) into sub from jsonb_array_elements(p_lines) e;
  if p_discount_vnd > sub then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"discountVnd","code":"RANGE"}]}'); end if;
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

create function dpg_txn.admin_rfq_withdraw_version(p_code text, p_version integer, p_reason text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq; v dpg_txn.quote_version;
begin
  if char_length(coalesce(p_reason, '')) > 1000 then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"reason","code":"RANGE"}]}'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;                                  -- same lock as accept: exactly one of them wins
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if r.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  if exists (select 1 from dpg_txn.quote_acceptance a where a.rfq_id = r.id) then return dpg_txn.err('RFQ_CLOSED'); end if;
  select * into v from dpg_txn.quote_version where rfq_id = r.id and version = p_version;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if v.state <> 'issued' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
  update dpg_txn.quote_version set state = 'withdrawn' where id = v.id;
  update dpg_txn.rfq set version = version + 1, updated_at = clock_timestamp() where id = r.id;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('rfq', r.id, 'quote_withdrawn', true, nullif(btrim(coalesce(p_reason, '')), ''), 'staff', left(p_staff, 64));
  return jsonb_build_object('ok', true, 'rfqVersion', r.version + 1);
end
$fn$;

create function dpg_txn.admin_rfq_external_acceptance(p_code text, p_version integer, p_evidence jsonb, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare r dpg_txn.rfq; v dpg_txn.quote_version; a dpg_txn.quote_acceptance; oid uuid; rec timestamptz;
begin
  -- BA5: the actual authorized customer's acceptance of the EXACT version, with channel, recorded time and reference; late or uncertain evidence needs a fresh acceptance
  if jsonb_typeof(p_evidence) is distinct from 'object' or coalesce(char_length(btrim(p_evidence ->> 'channel')), 0) not between 1 and 60 or coalesce(char_length(btrim(p_evidence ->> 'reference')), 0) not between 1 and 200
     or coalesce(p_evidence ->> 'recordedAt', '') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then return dpg_txn.err('INCOMPLETE_EVIDENCE'); end if;
  rec := (p_evidence ->> 'recordedAt')::timestamptz;
  if rec > clock_timestamp() + interval '5 minutes' then return dpg_txn.err('INCOMPLETE_EVIDENCE'); end if;
  select * into r from dpg_txn.rfq where code = p_code for update;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  if r.version <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
  select * into v from dpg_txn.quote_version where rfq_id = r.id and version = p_version;
  if not found then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
  select * into a from dpg_txn.quote_acceptance where rfq_id = r.id;
  if found then
    if a.version_id = v.id then return jsonb_build_object('ok', true, 'recognized', true, 'order', dpg_txn.order_view(a.order_id)); end if;   -- already converted for the SAME version: recognized, nothing recorded, nothing backdated
    return dpg_txn.err('RFQ_CLOSED');
  end if;
  if v.state <> 'issued' or (v.expires_at is not null and v.expires_at <= clock_timestamp()) or rec < v.issued_at then return dpg_txn.err('FRESH_ACCEPTANCE_REQUIRED'); end if;
  oid := dpg_txn.convert_quote(r, v, 'staff', jsonb_build_object('channel', btrim(p_evidence ->> 'channel'), 'reference', btrim(p_evidence ->> 'reference'), 'recordedAt', dpg_txn.iso(rec)), left(p_staff, 64));
  update dpg_txn.rfq set version = version + 1, updated_at = clock_timestamp() where id = r.id;
  return jsonb_build_object('ok', true, 'recognized', false, 'order', dpg_txn.order_view(oid), 'rfqVersion', r.version + 1);
end
$fn$;

create function dpg_txn.admin_event_append(p_subject text, p_code text, p_kind text, p_message text, p_expected_version integer, p_staff text) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $fn$
declare rid uuid; ver integer; msg text := btrim(coalesce(p_message, ''));
begin
  if p_subject not in ('rfq', 'order') or p_kind not in ('adjustment_answered', 'adjustment_declined', 'negotiation_note') or char_length(msg) not between 1 and 1500
     or (p_subject = 'order' and p_kind <> 'negotiation_note') then return dpg_txn.err('VALIDATION_FAILED', '{"fields":[{"name":"kind","code":"ENUM"}]}'); end if;
  if p_subject = 'rfq' then
    select id, version into rid, ver from dpg_txn.rfq where code = p_code for update;
    if rid is null then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
    if ver <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
    update dpg_txn.rfq set version = version + 1, updated_at = clock_timestamp() where id = rid;
  else
    select id, version into rid, ver from dpg_txn.purchase where code = p_code for update;
    if rid is null then return dpg_txn.err('NOT_FOUND_ADMIN'); end if;
    if ver <> p_expected_version then return dpg_txn.err('VERSION_CONFLICT'); end if;
    update dpg_txn.purchase set version = version + 1, updated_at = clock_timestamp() where id = rid;
  end if;
  insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values (p_subject, rid, p_kind, true, msg, 'staff', left(p_staff, 64));   -- appends history only; terms never change here
  return jsonb_build_object('ok', true, 'version', ver + 1);
end
$fn$;

create function dpg_txn.admin_change_resolve(p_code text, p_ref text, p_resolution text, p_reason text, p_proposal jsonb, p_expected_version integer, p_staff text) returns jsonb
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
    -- PLACEHOLDER policy (default deny, no invented rule): cancellable only while new/processing, nothing paid and nothing started; anything else is STATE_NOT_ALLOWED. No refund exists.
    if o.status not in ('new', 'processing') or o.payment_state = 'recorded' or o.fulfilment_state <> 'not_started' then return dpg_txn.err('STATE_NOT_ALLOWED'); end if;
    for inst in select * from dpg_txn.payment_instruction where purchase_id = o.id and state = 'open' loop
      update dpg_txn.payment_instruction set state = 'voided', voided_at = clock_timestamp() where id = inst.id;
      insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, actor, staff_ref) values ('order', o.id, 'payment_instruction_voided', true, 'staff', left(p_staff, 64));
    end loop;
    update dpg_txn.purchase set status = 'cancelled', payment_state = case when payment_state = 'awaiting' then 'not_requested' else payment_state end where id = o.id;
    update dpg_txn.change_request set state = 'cancel_accepted', staff_ref = left(p_staff, 64), resolved_at = clock_timestamp() where id = c.id;
    insert into dpg_txn.event (subject_kind, subject_id, kind, customer_visible, detail, actor, staff_ref) values ('order', o.id, 'change_cancel_accepted', true, nullif(btrim(coalesce(p_reason, '')), ''), 'staff', left(p_staff, 64));
  else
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

-- ------------------------------------------------------------------ access: functions only, never PUBLIC, never tables
revoke all on function dpg_txn.iso(timestamptz), dpg_txn.ledger_begin(text, uuid, text, text, text), dpg_txn.ledger_commit(text, text, uuid, text, text, text, uuid, jsonb), dpg_txn.ledger_refusal(text),
  dpg_txn.order_terms(uuid), dpg_txn.quote_versions(uuid, boolean), dpg_txn.convert_quote(dpg_txn.rfq, dpg_txn.quote_version, text, jsonb, text), dpg_txn.change_request_view(uuid),
  dpg_txn.trg_quote_version_state(), dpg_txn.trg_instruction_state(), dpg_txn.trg_change_request_state() from public;
revoke all on function dpg_txn.quote_decide(bytea, text, text, integer, boolean), dpg_txn.order_for_rfq(bytea, text), dpg_txn.rfq_adjust(bytea, text, text, text, text), dpg_txn.order_change_request(bytea, text, text, text, text, text),
  dpg_txn.order_change_decision(bytea, text, text, text, text, text), dpg_txn.admin_order_list(text, integer, integer), dpg_txn.admin_order_get(text), dpg_txn.admin_order_set_status(text, text, integer, text),
  dpg_txn.admin_order_add_note(text, text, integer, text), dpg_txn.admin_order_record_details(text, text, integer, text), dpg_txn.admin_order_confirm_fees(text, bigint, integer, text),
  dpg_txn.admin_order_issue_instruction(text, integer, text), dpg_txn.admin_order_record_payment(text, text, bigint, text, integer, text), dpg_txn.admin_order_record_fulfilment(text, text, text, integer, text),
  dpg_txn.admin_rfq_issue_version(text, jsonb, bigint, text, bigint, timestamptz, text, integer, text), dpg_txn.admin_rfq_withdraw_version(text, integer, text, integer, text),
  dpg_txn.admin_rfq_external_acceptance(text, integer, jsonb, integer, text), dpg_txn.admin_event_append(text, text, text, text, integer, text), dpg_txn.admin_change_resolve(text, text, text, text, jsonb, integer, text) from public;
grant execute on function dpg_txn.quote_decide(bytea, text, text, integer, boolean), dpg_txn.order_for_rfq(bytea, text), dpg_txn.rfq_adjust(bytea, text, text, text, text),
  dpg_txn.order_change_request(bytea, text, text, text, text, text), dpg_txn.order_change_decision(bytea, text, text, text, text, text) to dpg_txn_intake;
grant usage on schema dpg_txn to dpg_admin_api;   -- already held on TEST since the admin-inbox step of the foundation plan; repeated so this plan is self-sufficient (idempotent)
grant execute on function dpg_txn.admin_rfq_list(text, integer, integer), dpg_txn.admin_rfq_get(text), dpg_txn.admin_rfq_set_status(text, text, integer, text), dpg_txn.admin_rfq_add_note(text, text, integer, text) to dpg_admin_api;   -- the RFQ inbox functions of the foundation, repeated for self-sufficiency (idempotent)
grant execute on function dpg_txn.admin_order_list(text, integer, integer), dpg_txn.admin_order_get(text), dpg_txn.admin_order_set_status(text, text, integer, text), dpg_txn.admin_order_add_note(text, text, integer, text),
  dpg_txn.admin_order_record_details(text, text, integer, text), dpg_txn.admin_order_confirm_fees(text, bigint, integer, text), dpg_txn.admin_order_issue_instruction(text, integer, text),
  dpg_txn.admin_order_record_payment(text, text, bigint, text, integer, text), dpg_txn.admin_order_record_fulfilment(text, text, text, integer, text),
  dpg_txn.admin_rfq_issue_version(text, jsonb, bigint, text, bigint, timestamptz, text, integer, text), dpg_txn.admin_rfq_withdraw_version(text, integer, text, integer, text),
  dpg_txn.admin_rfq_external_acceptance(text, integer, jsonb, integer, text), dpg_txn.admin_event_append(text, text, text, text, integer, text), dpg_txn.admin_change_resolve(text, text, text, text, jsonb, integer, text) to dpg_admin_api;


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

  grant usage on schema dpg_txn to dpg_backup_reader;
  grant select on all tables in schema dpg_txn to dpg_backup_reader;
  grant select on all sequences in schema dpg_txn to dpg_backup_reader;

  -- Reviewed Production transport: old SET-only membership removed, no passwords or legacy data changed.
  revoke dpg_commerce_intake from dpg_order_intake_login;
  grant dpg_txn_intake to dpg_order_intake_login with inherit false, set true, admin false;
end
$bootstrap$;

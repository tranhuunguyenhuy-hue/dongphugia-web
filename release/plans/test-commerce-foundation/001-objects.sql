-- test-commerce-foundation step 1 (#703, TEST only): the NEW transaction foundation, schema dpg_txn.
-- Built from the accepted DPG-36/40/43 invariants (principal-bound idempotency, access grants, immutable snapshots, one RFQ per attempt)
-- and the current Catalogue (dpg_catalog.public_option). It reuses NOTHING of dpg_commerce / dpg_app commerce / dpg_v1: no old table, function,
-- cart store, product id or status machine. Tables carry NO grant; callers reach data only through the EXECUTE-only SECURITY DEFINER functions
-- below (pinned search_path, static SQL, schema-qualified). The browser holds no database credential: the Worker passes the SHA-256 of an
-- HttpOnly session token it issued, never a client-supplied principal. No price, voucher or total is ever written into an RFQ (CM-10).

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
  subject_kind text not null check (subject_kind in ('rfq')),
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
  operation text not null check (operation in ('rfq.submit')),
  key_hash bytea not null check (octet_length(key_hash) = 32),
  principal_id uuid not null references dpg_txn.principal (id),
  attempt_id text not null check (attempt_id ~ '^[A-Za-z0-9._:-]{8,100}$'),
  origin text not null check (origin in ('cart', 'buy_now', 'rfq_draft')),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  subject_kind text not null check (subject_kind in ('rfq')),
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
  subject_kind text not null check (subject_kind in ('rfq')),
  subject_id uuid not null,
  kind text not null check (kind in ('submitted', 'status_changed', 'internal_note')),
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

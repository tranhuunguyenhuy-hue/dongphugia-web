-- test-commerce-foundation step (TEST only, privileged): forward-fix of dpg_txn.rfq_submit found by the #703 Staging measurement (4.1 s inside the database, 0.6 s of it per catalogue probe, probed twice).
-- Same signature, owner, security definer, pinned search_path and EXECUTE grants (create or replace keeps them); same results, same writes, same error codes; only the catalogue probe changes.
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

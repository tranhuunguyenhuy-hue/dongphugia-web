-- test-commerce-ops step 1 (#704 slices 2-4, TEST only): schema for staff operations on orders (fees, payment instruction/record, fulfilment), the quote lifecycle
-- (immutable versions, acceptance, conversion to ONE order) and change / cancel requests with exact-terms consent. Builds on the applied foundation and orders plans (dpg_txn).
-- Widens subject/operation/kind constraints (the lint counts DROP CONSTRAINT as destructive: no data is dropped). New tables carry NO grant; append-only ones are guarded by triggers.

alter table dpg_txn.attempt drop constraint attempt_operation_check;
alter table dpg_txn.attempt add constraint attempt_operation_check check (operation in ('rfq.submit', 'order.submit', 'quote.accept', 'quote.decline', 'rfq.adjust', 'order.change', 'order.consent'));
alter table dpg_txn.attempt drop constraint attempt_origin_check;
alter table dpg_txn.attempt add constraint attempt_origin_check check (origin in ('cart', 'buy_now', 'rfq_draft', 'customer_action'));
alter table dpg_txn.event drop constraint event_kind_check;
alter table dpg_txn.event add constraint event_kind_check check (kind in ('submitted', 'status_changed', 'internal_note', 'fees_confirmed', 'payment_instruction_issued', 'payment_instruction_voided', 'payment_recorded',
  'fulfilment_recorded', 'quote_issued', 'quote_replaced', 'quote_withdrawn', 'quote_declined', 'quote_accepted', 'order_from_quote', 'adjustment_requested', 'adjustment_answered', 'adjustment_declined',
  'negotiation_note', 'change_requested', 'change_rejected', 'change_cancel_accepted', 'change_proposed', 'change_consented', 'change_declined'));
alter table dpg_txn.purchase drop constraint purchase_origin_check;
alter table dpg_txn.purchase add constraint purchase_origin_check check (origin in ('cart', 'buy_now', 'quote'));
alter table dpg_txn.purchase drop constraint purchase_fees_state_check;
alter table dpg_txn.purchase add constraint purchase_fees_state_check check (fees_state in ('pending', 'confirmed', 'none'));
alter table dpg_txn.purchase drop constraint purchase_check;      -- net = merchandise - voucher
alter table dpg_txn.purchase drop constraint purchase_check1;     -- voucher <= merchandise
alter table dpg_txn.purchase alter column delivery_address drop not null;   -- an order converted from a quote has no address until staff record it (ADM-COM-11 checks completeness)
alter table dpg_txn.purchase add column discount_vnd bigint not null default 0 check (discount_vnd >= 0);
alter table dpg_txn.purchase add column source_rfq_id uuid unique references dpg_txn.rfq (id);
alter table dpg_txn.purchase add constraint purchase_net_check check (net_vnd >= 0 and net_vnd = merchandise_vnd - voucher_vnd - discount_vnd);
alter table dpg_txn.purchase add constraint purchase_voucher_check check (voucher_vnd + discount_vnd <= merchandise_vnd and (source_rfq_id is null or voucher_vnd = 0));   -- a negotiated order never carries a retail voucher (3.23)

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

-- TEST only, synthetic data only: removes the objects of this step and restores the earlier constraints. Rows of the new tables are synthetic TEST data of this slice.
-- Order rows that came from a quote, and the events/ledger rows of the new operations, go first (append-only triggers are disabled around that removal and enabled again in this transaction).
alter table dpg_txn.event disable trigger event_immutable;
alter table dpg_txn.attempt disable trigger attempt_immutable;
alter table dpg_txn.order_fee disable trigger order_fee_immutable;
alter table dpg_txn.payment_record disable trigger payment_record_immutable;
alter table dpg_txn.fulfilment_event disable trigger fulfilment_event_immutable;
alter table dpg_txn.quote_version_line disable trigger quote_version_line_immutable;
alter table dpg_txn.quote_acceptance disable trigger quote_acceptance_immutable;
alter table dpg_txn.order_revision disable trigger order_revision_immutable;
alter table dpg_txn.payment_instruction disable trigger payment_instruction_state;
alter table dpg_txn.quote_version disable trigger quote_version_state;
alter table dpg_txn.change_request disable trigger change_request_state;
delete from dpg_txn.order_revision; delete from dpg_txn.change_request; delete from dpg_txn.quote_acceptance; delete from dpg_txn.quote_version_line; delete from dpg_txn.quote_version;
delete from dpg_txn.payment_record; delete from dpg_txn.payment_instruction; delete from dpg_txn.fulfilment_event; delete from dpg_txn.order_fee;
delete from dpg_txn.event where subject_kind = 'order' and subject_id in (select id from dpg_txn.purchase where origin = 'quote');
delete from dpg_txn.attempt where operation in ('quote.accept', 'quote.decline', 'rfq.adjust', 'order.change', 'order.consent');
delete from dpg_txn.event where kind not in ('submitted', 'status_changed', 'internal_note');
delete from dpg_txn.access_grant where subject_kind = 'order' and subject_id in (select id from dpg_txn.purchase where origin = 'quote');
alter table dpg_txn.purchase disable trigger purchase_identity;
alter table dpg_txn.purchase_line disable trigger purchase_line_immutable;
delete from dpg_txn.purchase_line where purchase_id in (select id from dpg_txn.purchase where origin = 'quote');
delete from dpg_txn.purchase where origin = 'quote';
alter table dpg_txn.purchase enable trigger purchase_identity;
alter table dpg_txn.purchase_line enable trigger purchase_line_immutable;
alter table dpg_txn.event enable trigger event_immutable;
alter table dpg_txn.attempt enable trigger attempt_immutable;
drop table dpg_txn.order_revision; drop table dpg_txn.change_request; drop table dpg_txn.quote_acceptance; drop table dpg_txn.quote_version_line; drop table dpg_txn.quote_version;
drop table dpg_txn.fulfilment_event; drop table dpg_txn.payment_record; drop table dpg_txn.payment_instruction; drop table dpg_txn.order_fee;
drop function dpg_txn.trg_change_request_state(); drop function dpg_txn.trg_instruction_state(); drop function dpg_txn.trg_quote_version_state();
alter table dpg_txn.purchase drop constraint purchase_voucher_check; alter table dpg_txn.purchase drop constraint purchase_net_check;
alter table dpg_txn.purchase drop column source_rfq_id; alter table dpg_txn.purchase drop column discount_vnd;
alter table dpg_txn.purchase alter column delivery_address set not null;
alter table dpg_txn.purchase add constraint purchase_check check (net_vnd >= 0 and net_vnd = merchandise_vnd - voucher_vnd);
alter table dpg_txn.purchase add constraint purchase_check1 check (voucher_vnd <= merchandise_vnd);
alter table dpg_txn.purchase drop constraint purchase_fees_state_check; alter table dpg_txn.purchase add constraint purchase_fees_state_check check (fees_state in ('pending', 'confirmed'));
alter table dpg_txn.purchase drop constraint purchase_origin_check; alter table dpg_txn.purchase add constraint purchase_origin_check check (origin in ('cart', 'buy_now'));
alter table dpg_txn.event drop constraint event_kind_check; alter table dpg_txn.event add constraint event_kind_check check (kind in ('submitted', 'status_changed', 'internal_note'));
alter table dpg_txn.attempt drop constraint attempt_origin_check; alter table dpg_txn.attempt add constraint attempt_origin_check check (origin in ('cart', 'buy_now', 'rfq_draft'));
alter table dpg_txn.attempt drop constraint attempt_operation_check; alter table dpg_txn.attempt add constraint attempt_operation_check check (operation in ('rfq.submit', 'order.submit'));
create or replace function dpg_txn.trg_purchase_identity() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $fn$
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

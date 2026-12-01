-- Project CA (#618): CANDIDATE manufacturer-catalogue layer for local / ephemeral validation ONLY.
-- Not a migration. Not applied to TEST or Production. Final physical schema requires PM/Owner acceptance of the
-- architecture proposal and a scoped M1 task. Everything lives in one throwaway schema so a test can drop it.
--
-- Layers (CA-D04 hybrid):
--   evidence      : source documents and raw records exactly as published (append-only, versioned by sha256)
--   manufacturer  : manufacturer items, their exact codes, and evidence-backed relations (no forced hierarchy)
--   DPG link      : the existing DPG commercial row (products.id) linked to at most one verified manufacturer item
-- Exception queue : anything ambiguous is recorded, never guessed.

create schema if not exists ca_candidate;
set search_path = ca_candidate;

-- Stand-ins for existing tables (dpg_app.brands / dpg_app.products) so the candidate can be validated in isolation.
create table brands (id integer primary key, slug text not null unique, name text not null);
create table products (
  id integer primary key,                    -- existing immutable DPG id (preserved, never re-keyed)
  sku text not null unique,                  -- existing DPG/legacy SKU string (preserved as-is)
  brand_id integer not null references brands(id),
  name text not null,
  primary_type text,                         -- DPG taxonomy (one of the approved assignable types)
  price numeric(15,2),                       -- DPG price policy unchanged (4.13/4.14): price is on the DPG item
  is_active boolean not null default true
);

-- ---------- evidence layer ----------
create table source_documents (
  id bigserial primary key,
  brand_id integer not null references brands(id),
  market text not null check (market ~ '^[A-Z]{2}$'),
  kind text not null check (kind in ('product_page','catalogue_pdf','price_list','spec_sheet','installation_manual','secondary_listing','legacy_row')),
  authority text not null check (authority in ('manufacturer','secondary','legacy')),
  url text not null,
  language text,
  published_version text,                    -- e.g. 'GenCat 2026', 'Ver 04/2026', 'Rv09'
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz not null,
  unique (url, content_sha256)               -- re-capturing identical content is a no-op
);

create table source_records (
  id bigserial primary key,
  document_id bigint not null references source_documents(id),
  raw_code text not null,                    -- exactly as published: punctuation, case and spacing preserved
  raw_name text,
  raw_payload jsonb not null default '{}',   -- parsed fields as published (prices, specs, labels); never normalised here
  parser_version text not null,
  unique (document_id, raw_code)
);

-- ---------- manufacturer layer ----------
create table mfr_items (
  id bigserial primary key,
  brand_id integer not null references brands(id),
  market text not null check (market ~ '^[A-Z]{2}$'),
  primary_code text not null,                -- the manufacturer's own item code (e.g. 'MS885DW25#XW', 'AC-969+CW-S15VN')
  item_kind text not null check (item_kind in ('item','set','finish_variant','component','spare_part','accessory','unknown')),
  catalogue_status text not null default 'current'
    check (catalogue_status in ('current','not_seen','discontinued_confirmed','superseded','unverified')),
  official_name text,                        -- manufacturer wording, untouched
  first_evidence_id bigint not null references source_records(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Every code a source uses for an item. code_key is the comparison key (upper-case, whitespace removed); the raw code
-- is kept verbatim. One code key resolves to exactly ONE manufacturer item within a brand+market: no duplicate identity.
create table mfr_item_codes (
  id bigserial primary key,
  item_id bigint not null references mfr_items(id),
  brand_id integer not null references brands(id),
  market text not null,
  raw_code text not null,
  code_key text not null check (code_key = upper(regexp_replace(raw_code, '\s', '', 'g'))),
  role text not null check (role in ('primary','page_title','system_sku','price_list','colour_suffixed','legacy_dpg','secondary_seller')),
  evidence_id bigint not null references source_records(id),
  unique (brand_id, market, code_key)
);

create table mfr_series (
  id bigserial primary key,
  brand_id integer not null references brands(id),
  market text not null,
  official_label text not null,              -- e.g. 'WASHLET S5', 'S400 line' exactly as the manufacturer writes it
  series_kind text not null check (series_kind in ('collection','product_line','washlet_line','spec_sheet_group','other')),
  evidence_id bigint not null references source_records(id),
  unique (brand_id, market, official_label)
);

create table mfr_series_members (
  series_id bigint not null references mfr_series(id),
  item_id bigint not null references mfr_items(id),
  evidence_id bigint not null references source_records(id),
  primary key (series_id, item_id)
);

-- Typed relations between manufacturer items. Every relation needs evidence; candidates are not used by Listing/PDP.
create table mfr_item_relations (
  id bigserial primary key,
  from_item_id bigint not null references mfr_items(id),
  to_item_id bigint not null references mfr_items(id),
  relation text not null check (relation in ('contains','finish_variant_of','compatible_with','superseded_by','spare_part_of','accessory_of')),
  quantity integer check (quantity is null or quantity > 0),
  component_role text,                       -- e.g. 'bowl','seat','in-wall tank','flush plate' (manufacturer wording)
  status text not null default 'candidate' check (status in ('candidate','verified','rejected')),
  evidence_id bigint not null references source_records(id),
  check (from_item_id <> to_item_id),
  unique (from_item_id, to_item_id, relation)
);

-- ---------- DPG link ----------
-- A DPG commercial row links to at most one VERIFIED manufacturer item and vice versa (partial unique indexes).
-- Candidate links may coexist for review; they never feed Listing, PDP, filters or price matching.
create table product_mfr_links (
  id bigserial primary key,
  product_id integer not null references products(id),
  item_id bigint not null references mfr_items(id),
  status text not null check (status in ('candidate','verified','rejected')),
  match_rule text not null,                  -- e.g. 'exact_official_code', 'candidate_documented_suffix'
  reviewed_by text,
  reviewed_at timestamptz,
  check (status <> 'verified' or (reviewed_by is not null and reviewed_at is not null) or match_rule = 'exact_official_code'),
  unique (product_id, item_id)
);
create unique index product_mfr_links_one_verified_per_product on product_mfr_links(product_id) where status = 'verified';
create unique index product_mfr_links_one_verified_per_item on product_mfr_links(item_id) where status = 'verified';

-- Brand identity: a link must not cross brands.
create function link_same_brand() returns trigger language plpgsql as $$
begin
  if (select brand_id from products where id = new.product_id) is distinct from (select brand_id from mfr_items where id = new.item_id) then
    raise exception 'brand mismatch between product % and manufacturer item %', new.product_id, new.item_id using errcode = '23514';
  end if;
  return new;
end $$;
create trigger product_mfr_links_same_brand before insert or update on product_mfr_links for each row execute function link_same_brand();

-- ---------- exceptions and batches ----------
create table import_batches (
  id bigserial primary key,
  label text not null,
  input_sha256 text not null,
  started_at timestamptz not null default now(),
  state text not null default 'applied' check (state in ('applied','rolled_back'))
);

create table exceptions (
  id bigserial primary key,
  batch_id bigint references import_batches(id),
  kind text not null check (kind in ('code_conflict','duplicate_candidate','unverified_combination','missing_from_source','ambiguous_code','brand_mismatch','other')),
  subject text not null,
  detail jsonb not null default '{}',
  state text not null default 'open' check (state in ('open','accepted_exception','resolved')),
  unique (kind, subject)
);

-- Change history for rollback by batch: every applied change records before/after.
create table change_log (
  id bigserial primary key,
  batch_id bigint not null references import_batches(id),
  table_name text not null,
  row_id bigint not null,
  op text not null check (op in ('insert','update')),
  before jsonb,
  after jsonb
);

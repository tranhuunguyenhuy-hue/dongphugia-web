-- Project CA (#618) — Manufacturer-first catalogue TARGET (feasibility prototype, local/isolated only).
-- One authority for catalogue identity: dpg_catalog. The legacy dpg_app catalogue is never modified; it is linked
-- for commercial data reuse, URL/order-reference preservation and cutover only.
--
--   product  = one Listing Card = one manufacturer item (CA-D10)
--   sku      = one exact, transactable manufacturer code: the item itself or one of its published finish options
--   code     = every code that resolves to a sku (manufacturer page/system/catalogue codes, legacy DPG SKU) — unique
--   price    = commercial price per sku from DPG (incl. its Hita provenance); manufacturer MSRP stays on the sku as evidence
--   media    = images per product/sku with source and rights status
--   legacy   = link sku -> legacy dpg_app.products.id (price/media reuse, URL mapping, order references)
-- Not created: Family / Variant group / Relationship tables of the legacy model (CA-D04/D07).

drop schema if exists dpg_catalog cascade;
create schema dpg_catalog;
set search_path = dpg_catalog;

create table brand (code text primary key check (code in ('TOTO','INAX')), name text not null);

create table source_document (
  id bigserial primary key,
  brand text not null references brand(code),
  market text not null check (market ~ '^[A-Z]{2}$'),
  kind text not null check (kind in ('product_page','catalogue_pdf','legacy_export')),
  authority text not null check (authority in ('manufacturer','dpg_legacy')),
  url text not null,
  version text,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  unique (url, content_sha256)
);

create table product (
  id bigserial primary key,
  brand text not null references brand(code),
  market text not null,
  product_key text not null,                         -- manufacturer listing code (page title code or item code), exact
  official_title text,                               -- manufacturer wording, untouched
  display_name text,                                 -- DPG normalised name (separate layer, CA-D03)
  type48 text,                                       -- approved DPG taxonomy (10 groups / 48 types); null = unassigned
  kind text not null check (kind in ('item','set','part','kitchen_out_of_scope')),
  lifecycle text not null default 'current' check (lifecycle in ('current','not_seen','archived')),
  source_document_id bigint references source_document(id),
  updated_at timestamptz not null default now(),
  unique (brand, market, product_key),
  unique (id, brand, market)
);

create table sku (
  id bigserial primary key,
  product_id bigint not null,
  brand text not null,
  market text not null,
  mfr_code text not null check (mfr_code !~* '#PARENT$'),  -- a website placeholder is never a sellable code (R02)
  option_label text,                                 -- published finish label; null when the item has no options
  is_option boolean not null default false,          -- true = one of several published finish options of the card
  specs jsonb not null default '[]',                 -- raw published key/value lines
  dimensions text,
  msrp_vnd bigint check (msrp_vnd is null or msrp_vnd > 0),
  msrp_promo_vnd bigint check (msrp_promo_vnd is null or msrp_promo_vnd > 0),
  description_chars integer not null default 0,
  essential_missing text[] not null default '{}',   -- type-specific essential facts not found in the official source
  essential_from_dpg text[] not null default '{}',  -- of those, facts stated by the exactly matched DPG legacy row (secondary)
  status text not null default 'active' check (status in ('active','held','archived')),
  updated_at timestamptz not null default now(),
  foreign key (product_id, brand, market) references product(id, brand, market) on delete cascade,  -- same brand+market (R03)
  unique (id, brand, market)
);

create table code (
  id bigserial primary key,
  sku_id bigint not null,
  brand text not null,
  market text not null,
  raw_code text not null,
  code_key text not null check (code_key = upper(regexp_replace(raw_code, '\s', '', 'g'))),
  role text not null check (role in ('primary','page_title','system_code','legacy_dpg')),
  foreign key (sku_id, brand, market) references sku(id, brand, market) on delete cascade,
  unique (brand, market, code_key)                   -- an exact code resolves to exactly one sku
);

-- A code claimed by two different manufacturer items is quarantined: it resolves to nothing until reviewed (R03).
create table code_conflict (
  brand text not null references brand(code),
  market text not null,
  code_key text not null,
  claimants jsonb not null,
  state text not null default 'open' check (state in ('open','resolved')),
  primary key (brand, market, code_key)
);

create table legacy_link (
  sku_id bigint not null references sku(id) on delete cascade,
  legacy_product_id integer not null,                -- dpg_app.products.id (read-only reference; never modified)
  legacy_slug text,
  match text not null check (match in ('exact','adapter_rule','review')),
  rule text not null,
  primary key (sku_id, legacy_product_id)
);
create unique index legacy_link_one_trusted_sku_per_legacy_row on legacy_link(legacy_product_id) where match in ('exact','adapter_rule');

create table price (
  sku_id bigint primary key references sku(id) on delete cascade,
  source text not null check (source in ('dpg_hita','dpg_manual')),
  legacy_product_id integer not null,
  list_price numeric(15,2),
  sale_price numeric(15,2),
  price numeric(15,2) not null check (price > 0),
  as_of timestamptz,
  basis text not null check (basis in ('exact','adapter_rule'))  -- never copied from another finish/configuration
);

create table media (
  id bigserial primary key,
  product_id bigint references product(id) on delete cascade,
  sku_id bigint references sku(id) on delete cascade,
  url text not null,
  source text not null check (source in ('dpg_cdn','manufacturer_site')),
  -- Owner confirmed (#618, 2026-12-02) that DPG may use official TOTO/INAX product data, images and PDFs.
  -- DPG's existing images stay as they are (their Hita-era provenance is not re-certified here).
  rights text not null check (rights in ('dpg_existing','manufacturer_authorized')),
  role text not null default 'photo' check (role in ('photo','option','technical','description','placeholder')),
  status text not null default 'candidate' check (status in ('candidate','selected','excluded')),  -- placeholders are excluded, never deleted
  check (product_id is not null or sku_id is not null),
  unique (product_id, sku_id, url)
);

create table exception (
  id bigserial primary key,
  kind text not null check (kind in ('code_conflict','placeholder_only','ambiguous_code','price_conflict','unassigned_type','duplicate_legacy')),
  subject text not null,
  detail jsonb not null default '{}',
  unique (kind, subject)
);

-- Batches and a before/after change log: a batch can be rolled back exactly, including its updates (R05).
create table import_batch (
  id bigserial primary key,
  label text not null,
  input_sha256 text not null,
  state text not null default 'applied' check (state in ('applied','rolled_back')),
  created_at timestamptz not null default clock_timestamp()
);
create table change_log (
  id bigserial primary key,
  batch_id bigint not null references import_batch(id),
  table_name text not null,
  row_pk jsonb not null,
  op text not null check (op in ('insert','update')),
  before jsonb
);

-- Readiness (MVPD) per sku and per card. Publication still needs the eligibility rules (CA-D05/D12); this is data readiness.
create view sku_readiness as
select s.id as sku_id, p.id as product_id, s.brand, p.type48, p.kind,
       true as identity_ok,                                                          -- exact, non-placeholder code (enforced)
       p.type48 is not null and p.type48 <> 'OUT_OF_SCOPE_KITCHEN' as type_ok,
       coalesce(p.display_name, p.official_title) is not null as name_ok,
       exists (select 1 from media m where (m.sku_id = s.id or (m.product_id = p.id and m.sku_id is null)) and m.rights = 'dpg_existing' and m.status <> 'excluded') as media_dpg,
       exists (select 1 from media m where (m.sku_id = s.id or (m.product_id = p.id and m.sku_id is null)) and m.status <> 'excluded') as media_any,
       exists (select 1 from media m where (m.sku_id = s.id or (m.product_id = p.id and m.sku_id is null)) and m.status <> 'excluded' and m.source = 'manufacturer_site') as media_mfr,
       (s.specs <> '[]'::jsonb or s.dimensions is not null) as specs_any,
       cardinality(s.essential_missing) = 0 as essentials_ok,
       s.essential_missing <@ s.essential_from_dpg as essentials_ok_with_dpg,
       exists (select 1 from price pr where pr.sku_id = s.id) as priced,
       s.status
from sku s join product p on p.id = s.product_id;

DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$-- Sequences, tables, primary/unique/check constraints, row level security and grants. Foreign keys and secondary indexes follow the data load.
CREATE SEQUENCE dpg_catalog."attribute_value_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."change_log_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."code_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."content_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."eligibility_exception_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."exception_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."import_batch_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."import_stage_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."media_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."patch_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."price_version_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."product_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."relation_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."series_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."sku_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."source_document_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE SEQUENCE dpg_catalog."voucher_id_seq" AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE;
CREATE TABLE dpg_catalog."attribute_applicability" (
  "type48" text NOT NULL,
  "attribute_key" text NOT NULL,
  "requirement" text NOT NULL
);
CREATE TABLE dpg_catalog."attribute_def" (
  "key" text NOT NULL,
  "label_vi" text NOT NULL,
  "scope" text NOT NULL,
  "value_type" text NOT NULL,
  "unit" text,
  "enum_values" jsonb,
  "filterable" boolean DEFAULT false NOT NULL,
  "display_order" integer DEFAULT 100 NOT NULL,
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."attribute_value" (
  "id" bigint DEFAULT nextval('dpg_catalog.attribute_value_id_seq'::regclass) NOT NULL,
  "sku_id" bigint,
  "product_id" bigint,
  "attribute_key" text NOT NULL,
  "source" text NOT NULL,
  "state" text DEFAULT 'known'::text NOT NULL,
  "value_text" text,
  "value_num" numeric,
  "value_unit" text,
  "value_json" jsonb,
  "raw_text" text,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "batch_id" bigint,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."brand" (
  "code" text NOT NULL,
  "name" text NOT NULL
);
CREATE TABLE dpg_catalog."change_log" (
  "id" bigint DEFAULT nextval('dpg_catalog.change_log_id_seq'::regclass) NOT NULL,
  "batch_id" bigint NOT NULL,
  "table_name" text NOT NULL,
  "row_pk" jsonb NOT NULL,
  "op" text NOT NULL,
  "before" jsonb
);
CREATE TABLE dpg_catalog."code" (
  "id" bigint DEFAULT nextval('dpg_catalog.code_id_seq'::regclass) NOT NULL,
  "sku_id" bigint NOT NULL,
  "brand" text NOT NULL,
  "market" text NOT NULL,
  "raw_code" text NOT NULL,
  "code_key" text NOT NULL,
  "role" text NOT NULL
);
CREATE TABLE dpg_catalog."code_conflict" (
  "brand" text NOT NULL,
  "market" text NOT NULL,
  "code_key" text NOT NULL,
  "claimants" jsonb NOT NULL,
  "state" text DEFAULT 'open'::text NOT NULL
);
CREATE TABLE dpg_catalog."content" (
  "id" bigint DEFAULT nextval('dpg_catalog.content_id_seq'::regclass) NOT NULL,
  "product_id" bigint NOT NULL,
  "locale" text DEFAULT 'vi'::text NOT NULL,
  "title" text,
  "short_description" text,
  "long_description" text,
  "highlights" jsonb,
  "selection_guide" text,
  "install_guide" text,
  "seo_title" text,
  "seo_description" text,
  "image_alt" jsonb,
  "status" text DEFAULT 'draft'::text NOT NULL,
  "authored_by" text NOT NULL,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "batch_id" bigint,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."eligibility_exception" (
  "id" bigint DEFAULT nextval('dpg_catalog.eligibility_exception_id_seq'::regclass) NOT NULL,
  "sku_id" bigint NOT NULL,
  "permits" text[] NOT NULL,
  "reviewer" text NOT NULL,
  "reason" text NOT NULL,
  "evidence_url" text NOT NULL,
  "claims_manufacturer_verification" boolean DEFAULT false NOT NULL,
  "status" text DEFAULT 'active'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "revoked_at" timestamp with time zone
);
CREATE TABLE dpg_catalog."exception" (
  "id" bigint DEFAULT nextval('dpg_catalog.exception_id_seq'::regclass) NOT NULL,
  "kind" text NOT NULL,
  "subject" text NOT NULL,
  "detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "state" text DEFAULT 'open'::text NOT NULL
);
CREATE TABLE dpg_catalog."import_batch" (
  "id" bigint DEFAULT nextval('dpg_catalog.import_batch_id_seq'::regclass) NOT NULL,
  "label" text NOT NULL,
  "input_sha256" text NOT NULL,
  "state" text DEFAULT 'applied'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE dpg_catalog."import_stage" (
  "id" bigint DEFAULT nextval('dpg_catalog.import_stage_id_seq'::regclass) NOT NULL,
  "upload_id" uuid NOT NULL,
  "seq" integer NOT NULL,
  "total" integer NOT NULL,
  "payload" text NOT NULL,
  "uploaded_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."legacy_content_public" (
  "product_id" bigint NOT NULL,
  "content_id" bigint,
  "body" text NOT NULL,
  "segments_total" integer NOT NULL,
  "segments_removed" integer NOT NULL,
  "removed_sha256" text[] DEFAULT '{}'::text[] NOT NULL,
  "cleaner_version" text NOT NULL,
  "evidence" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "legacy_product_id" bigint
);
CREATE TABLE dpg_catalog."legacy_document" (
  "legacy_document_id" bigint NOT NULL,
  "legacy_product_id" bigint NOT NULL,
  "title" text NOT NULL,
  "url" text NOT NULL,
  "doc_type" text NOT NULL,
  "file_ext" text,
  "sort_order" integer NOT NULL,
  "state" text NOT NULL,
  "source" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."legacy_export_stage" (
  "legacy_product_id" bigint NOT NULL,
  "text" text NOT NULL,
  "raw_sha256" text NOT NULL,
  "fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
  "source" jsonb NOT NULL
);
CREATE TABLE dpg_catalog."legacy_link" (
  "sku_id" bigint NOT NULL,
  "legacy_product_id" integer NOT NULL,
  "legacy_slug" text,
  "match" text NOT NULL,
  "rule" text NOT NULL
);
CREATE TABLE dpg_catalog."legacy_url_inventory" (
  "path" text NOT NULL,
  "section" text,
  "subcat" text,
  "slug" text,
  "fetched_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE dpg_catalog."media" (
  "id" bigint DEFAULT nextval('dpg_catalog.media_id_seq'::regclass) NOT NULL,
  "product_id" bigint,
  "sku_id" bigint,
  "url" text NOT NULL,
  "source" text NOT NULL,
  "rights" text NOT NULL,
  "role" text DEFAULT 'photo'::text NOT NULL,
  "status" text DEFAULT 'candidate'::text NOT NULL,
  "selection_reason" text,
  "kind" text,
  "hero_grade" text,
  "derivative_of" bigint,
  "sha256" text,
  "width" integer,
  "height" integer,
  "bytes" bigint,
  "has_alpha" boolean,
  "aspect" text,
  "storage_ref" text,
  "verified" boolean DEFAULT false NOT NULL,
  "batch_id" bigint
);
CREATE TABLE dpg_catalog."patch" (
  "id" bigint DEFAULT nextval('dpg_catalog.patch_id_seq'::regclass) NOT NULL,
  "kind" text NOT NULL,
  "producer" text NOT NULL,
  "manifest_sha256" text NOT NULL,
  "version" text NOT NULL,
  "label" text NOT NULL,
  "status" text DEFAULT 'staged'::text NOT NULL,
  "row_count" integer DEFAULT 0 NOT NULL,
  "applied_batch_id" bigint,
  "result" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "applied_at" timestamp with time zone
);
CREATE TABLE dpg_catalog."patch_row" (
  "patch_id" bigint NOT NULL,
  "seq" integer NOT NULL,
  "key" jsonb NOT NULL,
  "payload" jsonb NOT NULL
);
CREATE TABLE dpg_catalog."price" (
  "sku_id" bigint NOT NULL,
  "source" text NOT NULL,
  "legacy_product_id" integer NOT NULL,
  "list_price" numeric(15,2),
  "sale_price" numeric(15,2),
  "price" numeric(15,2) NOT NULL,
  "as_of" timestamp with time zone,
  "basis" text NOT NULL,
  "status" text DEFAULT 'valid'::text NOT NULL,
  "invalidated_reason" text
);
CREATE TABLE dpg_catalog."price_version" (
  "id" bigint DEFAULT nextval('dpg_catalog.price_version_id_seq'::regclass) NOT NULL,
  "sku_id" bigint NOT NULL,
  "source" text NOT NULL,
  "observed_at" timestamp with time zone NOT NULL,
  "legacy_product_id" integer NOT NULL,
  "website_status" text,
  "list_price" numeric(15,2),
  "sale_price" numeric(15,2),
  "price" numeric(15,2),
  "voucher_vnd" bigint,
  "outcome" text NOT NULL,
  "reason" text,
  "applied" boolean NOT NULL,
  "batch_id" bigint,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."product" (
  "id" bigint DEFAULT nextval('dpg_catalog.product_id_seq'::regclass) NOT NULL,
  "brand" text NOT NULL,
  "market" text NOT NULL,
  "product_key" text NOT NULL,
  "official_title" text,
  "display_name" text,
  "type48" text,
  "kind" text NOT NULL,
  "lifecycle" text DEFAULT 'current'::text NOT NULL,
  "source_document_id" bigint,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."product_series" (
  "product_id" bigint NOT NULL,
  "series_id" bigint NOT NULL
);
CREATE TABLE dpg_catalog."relation" (
  "id" bigint DEFAULT nextval('dpg_catalog.relation_id_seq'::regclass) NOT NULL,
  "kind" text NOT NULL,
  "from_sku_id" bigint,
  "from_product_id" bigint,
  "to_sku_id" bigint,
  "to_product_id" bigint,
  "state" text DEFAULT 'candidate'::text NOT NULL,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "batch_id" bigint,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."series" (
  "id" bigint DEFAULT nextval('dpg_catalog.series_id_seq'::regclass) NOT NULL,
  "brand" text NOT NULL,
  "name" text NOT NULL,
  "official" boolean DEFAULT true NOT NULL,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."sku" (
  "id" bigint DEFAULT nextval('dpg_catalog.sku_id_seq'::regclass) NOT NULL,
  "product_id" bigint NOT NULL,
  "brand" text NOT NULL,
  "market" text NOT NULL,
  "mfr_code" text NOT NULL,
  "option_label" text,
  "is_option" boolean DEFAULT false NOT NULL,
  "specs" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "dimensions" text,
  "msrp_vnd" bigint,
  "msrp_promo_vnd" bigint,
  "description_chars" integer DEFAULT 0 NOT NULL,
  "essential_missing" text[] DEFAULT '{}'::text[] NOT NULL,
  "essential_from_dpg" text[] DEFAULT '{}'::text[] NOT NULL,
  "status" text DEFAULT 'active'::text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE dpg_catalog."source_document" (
  "id" bigint DEFAULT nextval('dpg_catalog.source_document_id_seq'::regclass) NOT NULL,
  "brand" text NOT NULL,
  "market" text NOT NULL,
  "kind" text NOT NULL,
  "authority" text NOT NULL,
  "url" text NOT NULL,
  "version" text,
  "captured_on" date,
  "content_sha256" text NOT NULL
);
CREATE TABLE dpg_catalog."voucher" (
  "id" bigint DEFAULT nextval('dpg_catalog.voucher_id_seq'::regclass) NOT NULL,
  "sku_id" bigint NOT NULL,
  "amount_vnd" bigint NOT NULL,
  "state" text NOT NULL,
  "reason" text,
  "stacking" text DEFAULT 'single_use'::text NOT NULL,
  "applies_to" text DEFAULT 'retail_cart'::text NOT NULL,
  "conditions" text,
  "source" text NOT NULL,
  "legacy_product_id" integer,
  "price_status" text,
  "as_of" timestamp with time zone,
  "batch_id" bigint,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER SEQUENCE dpg_catalog."attribute_value_id_seq" OWNED BY dpg_catalog.attribute_value.id;
ALTER SEQUENCE dpg_catalog."change_log_id_seq" OWNED BY dpg_catalog.change_log.id;
ALTER SEQUENCE dpg_catalog."code_id_seq" OWNED BY dpg_catalog.code.id;
ALTER SEQUENCE dpg_catalog."content_id_seq" OWNED BY dpg_catalog.content.id;
ALTER SEQUENCE dpg_catalog."eligibility_exception_id_seq" OWNED BY dpg_catalog.eligibility_exception.id;
ALTER SEQUENCE dpg_catalog."exception_id_seq" OWNED BY dpg_catalog.exception.id;
ALTER SEQUENCE dpg_catalog."import_batch_id_seq" OWNED BY dpg_catalog.import_batch.id;
ALTER SEQUENCE dpg_catalog."import_stage_id_seq" OWNED BY dpg_catalog.import_stage.id;
ALTER SEQUENCE dpg_catalog."media_id_seq" OWNED BY dpg_catalog.media.id;
ALTER SEQUENCE dpg_catalog."patch_id_seq" OWNED BY dpg_catalog.patch.id;
ALTER SEQUENCE dpg_catalog."price_version_id_seq" OWNED BY dpg_catalog.price_version.id;
ALTER SEQUENCE dpg_catalog."product_id_seq" OWNED BY dpg_catalog.product.id;
ALTER SEQUENCE dpg_catalog."relation_id_seq" OWNED BY dpg_catalog.relation.id;
ALTER SEQUENCE dpg_catalog."series_id_seq" OWNED BY dpg_catalog.series.id;
ALTER SEQUENCE dpg_catalog."sku_id_seq" OWNED BY dpg_catalog.sku.id;
ALTER SEQUENCE dpg_catalog."source_document_id_seq" OWNED BY dpg_catalog.source_document.id;
ALTER SEQUENCE dpg_catalog."voucher_id_seq" OWNED BY dpg_catalog.voucher.id;
ALTER TABLE dpg_catalog."attribute_applicability" ADD CONSTRAINT "attribute_applicability_pkey" PRIMARY KEY (type48, attribute_key);
ALTER TABLE dpg_catalog."attribute_applicability" ADD CONSTRAINT "attribute_applicability_requirement_check" CHECK ((requirement = ANY (ARRAY['essential'::text, 'display'::text, 'optional'::text])));
ALTER TABLE dpg_catalog."attribute_applicability" ADD CONSTRAINT "attribute_applicability_type48_check" CHECK ((type48 ~ '^T[0-9]{2}(\.[0-9]{2})?$'::text));
ALTER TABLE dpg_catalog."attribute_applicability" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."attribute_applicability" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."attribute_applicability" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_check" CHECK (((value_type <> 'enum'::text) OR (enum_values IS NOT NULL)));
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_enum_values_check" CHECK (((enum_values IS NULL) OR (jsonb_typeof(enum_values) = 'array'::text)));
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_key_check" CHECK ((key ~ '^[a-z][a-z0-9_]{1,47}$'::text));
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_label_vi_check" CHECK (((length(label_vi) >= 1) AND (length(label_vi) <= 120)));
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_pkey" PRIMARY KEY (key);
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_scope_check" CHECK ((scope = ANY (ARRAY['card'::text, 'sku'::text])));
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_unit_check" CHECK (((unit IS NULL) OR ((length(unit) >= 1) AND (length(unit) <= 16))));
ALTER TABLE dpg_catalog."attribute_def" ADD CONSTRAINT "attribute_def_value_type_check" CHECK ((value_type = ANY (ARRAY['text'::text, 'number'::text, 'boolean'::text, 'enum'::text, 'dimensions'::text, 'range'::text])));
ALTER TABLE dpg_catalog."attribute_def" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."attribute_def" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."attribute_def" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_check" CHECK (((sku_id IS NULL) <> (product_id IS NULL)));
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_check1" CHECK (((state <> 'known'::text) OR (value_text IS NOT NULL) OR (value_num IS NOT NULL) OR (value_json IS NOT NULL)));
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_check2" CHECK (((value_num IS NULL) OR (value_unit IS NOT NULL) OR (value_text IS NOT NULL) OR true));
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_evidence_check" CHECK ((jsonb_typeof(evidence) = 'object'::text));
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_source_check" CHECK ((source = ANY (ARRAY['official_pdf'::text, 'official_page'::text, 'editorial_verified'::text, 'dpg_legacy'::text])));
ALTER TABLE dpg_catalog."attribute_value" ADD CONSTRAINT "attribute_value_state_check" CHECK ((state = ANY (ARRAY['known'::text, 'unknown'::text, 'conflict'::text])));
ALTER TABLE dpg_catalog."attribute_value" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."attribute_value" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."attribute_value" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."brand" ADD CONSTRAINT "brand_code_check" CHECK ((code = ANY (ARRAY['TOTO'::text, 'INAX'::text])));
ALTER TABLE dpg_catalog."brand" ADD CONSTRAINT "brand_pkey" PRIMARY KEY (code);
ALTER TABLE dpg_catalog."brand" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."brand" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."brand" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."change_log" ADD CONSTRAINT "change_log_op_check" CHECK ((op = ANY (ARRAY['insert'::text, 'update'::text])));
ALTER TABLE dpg_catalog."change_log" ADD CONSTRAINT "change_log_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."change_log" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."change_log" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."change_log" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."code" ADD CONSTRAINT "code_brand_market_code_key_key" UNIQUE (brand, market, code_key);
ALTER TABLE dpg_catalog."code" ADD CONSTRAINT "code_check" CHECK ((code_key = upper(regexp_replace(raw_code, '\s'::text, ''::text, 'g'::text))));
ALTER TABLE dpg_catalog."code" ADD CONSTRAINT "code_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."code" ADD CONSTRAINT "code_raw_code_check" CHECK ((raw_code !~* '#PARENT$'::text));
ALTER TABLE dpg_catalog."code" ADD CONSTRAINT "code_role_check" CHECK ((role = ANY (ARRAY['primary'::text, 'page_title'::text, 'system_code'::text, 'legacy_dpg'::text])));
ALTER TABLE dpg_catalog."code" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."code" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."code" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."code_conflict" ADD CONSTRAINT "code_conflict_pkey" PRIMARY KEY (brand, market, code_key);
ALTER TABLE dpg_catalog."code_conflict" ADD CONSTRAINT "code_conflict_state_check" CHECK ((state = ANY (ARRAY['open'::text, 'resolved'::text])));
ALTER TABLE dpg_catalog."code_conflict" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."code_conflict" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."code_conflict" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_authored_by_check" CHECK ((authored_by = ANY (ARRAY['codex'::text, 'claude'::text, 'dpg_legacy'::text])));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_check" CHECK (((status <> 'approved'::text) OR ((title IS NOT NULL) AND (short_description IS NOT NULL) AND (long_description IS NOT NULL) AND (seo_title IS NOT NULL) AND (seo_description IS NOT NULL))));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_evidence_check" CHECK ((jsonb_typeof(evidence) = 'object'::text));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_highlights_check" CHECK (((highlights IS NULL) OR ((jsonb_typeof(highlights) = 'array'::text) AND ((jsonb_array_length(highlights) >= 1) AND (jsonb_array_length(highlights) <= 8)))));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_image_alt_check" CHECK (((image_alt IS NULL) OR (jsonb_typeof(image_alt) = 'object'::text)));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_install_guide_check" CHECK (((install_guide IS NULL) OR (length(install_guide) <= 1500)));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_locale_check" CHECK ((locale = 'vi'::text));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_long_description_check" CHECK (((long_description IS NULL) OR ((length(long_description) >= 80) AND (length(long_description) <= 4000))));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_product_id_locale_key" UNIQUE (product_id, locale);
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_selection_guide_check" CHECK (((selection_guide IS NULL) OR (length(selection_guide) <= 1500)));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_seo_description_check" CHECK (((seo_description IS NULL) OR ((length(seo_description) >= 50) AND (length(seo_description) <= 170))));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_seo_title_check" CHECK (((seo_title IS NULL) OR ((length(seo_title) >= 10) AND (length(seo_title) <= 70))));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_short_description_check" CHECK (((short_description IS NULL) OR ((length(short_description) >= 20) AND (length(short_description) <= 400))));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'approved'::text, 'rejected'::text])));
ALTER TABLE dpg_catalog."content" ADD CONSTRAINT "content_title_check" CHECK (((title IS NULL) OR ((length(title) >= 8) AND (length(title) <= 160))));
ALTER TABLE dpg_catalog."content" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."content" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."content" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_check" CHECK (((status = 'revoked'::text) = (revoked_at IS NOT NULL)));
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_claims_manufacturer_verification_check" CHECK ((claims_manufacturer_verification IS FALSE));
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_evidence_url_check" CHECK ((length(evidence_url) > 0));
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_permits_check" CHECK (((cardinality(permits) > 0) AND (permits <@ ARRAY['list'::text, 'buy'::text, 'quote'::text, 'index'::text])));
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_reason_check" CHECK ((length(reason) > 0));
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_reviewer_check" CHECK ((length(reviewer) > 0));
ALTER TABLE dpg_catalog."eligibility_exception" ADD CONSTRAINT "eligibility_exception_status_check" CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text])));
ALTER TABLE dpg_catalog."eligibility_exception" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."eligibility_exception" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."eligibility_exception" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."exception" ADD CONSTRAINT "exception_kind_check" CHECK ((kind = ANY (ARRAY['code_conflict'::text, 'placeholder_only'::text, 'ambiguous_code'::text, 'price_conflict'::text, 'unassigned_type'::text, 'duplicate_legacy'::text])));
ALTER TABLE dpg_catalog."exception" ADD CONSTRAINT "exception_kind_subject_key" UNIQUE (kind, subject);
ALTER TABLE dpg_catalog."exception" ADD CONSTRAINT "exception_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."exception" ADD CONSTRAINT "exception_state_check" CHECK ((state = ANY (ARRAY['open'::text, 'resolved'::text, 'accepted'::text])));
ALTER TABLE dpg_catalog."exception" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."exception" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."exception" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."import_batch" ADD CONSTRAINT "import_batch_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."import_batch" ADD CONSTRAINT "import_batch_state_check" CHECK ((state = ANY (ARRAY['applied'::text, 'rolled_back'::text])));
ALTER TABLE dpg_catalog."import_batch" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."import_batch" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."import_batch" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."import_stage" ADD CONSTRAINT "import_stage_check" CHECK ((((total >= 1) AND (total <= 64)) AND (seq < total)));
ALTER TABLE dpg_catalog."import_stage" ADD CONSTRAINT "import_stage_payload_check" CHECK ((length(payload) <= 600000));
ALTER TABLE dpg_catalog."import_stage" ADD CONSTRAINT "import_stage_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."import_stage" ADD CONSTRAINT "import_stage_seq_check" CHECK (((seq >= 0) AND (seq < 64)));
ALTER TABLE dpg_catalog."import_stage" ADD CONSTRAINT "import_stage_upload_id_seq_key" UNIQUE (upload_id, seq);
ALTER TABLE dpg_catalog."import_stage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."import_stage" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."import_stage" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."legacy_content_public" ADD CONSTRAINT "legacy_content_public_body_check" CHECK (((length(body) >= 200) AND (length(body) <= 4000)));
ALTER TABLE dpg_catalog."legacy_content_public" ADD CONSTRAINT "legacy_content_public_content_id_key" UNIQUE (content_id);
ALTER TABLE dpg_catalog."legacy_content_public" ADD CONSTRAINT "legacy_content_public_evidence_check" CHECK ((jsonb_typeof(evidence) = 'object'::text));
ALTER TABLE dpg_catalog."legacy_content_public" ADD CONSTRAINT "legacy_content_public_pkey" PRIMARY KEY (product_id);
ALTER TABLE dpg_catalog."legacy_content_public" ADD CONSTRAINT "legacy_content_public_source_check" CHECK (((content_id IS NOT NULL) OR (legacy_product_id IS NOT NULL)));
ALTER TABLE dpg_catalog."legacy_document" ADD CONSTRAINT "legacy_document_check" CHECK (((state <> 'public'::text) OR (url ~ '^https://'::text)));
ALTER TABLE dpg_catalog."legacy_document" ADD CONSTRAINT "legacy_document_doc_type_check" CHECK ((doc_type = ANY (ARRAY['pdf'::text, 'cad'::text, 'image'::text])));
ALTER TABLE dpg_catalog."legacy_document" ADD CONSTRAINT "legacy_document_pkey" PRIMARY KEY (legacy_document_id);
ALTER TABLE dpg_catalog."legacy_document" ADD CONSTRAINT "legacy_document_source_check" CHECK ((jsonb_typeof(source) = 'object'::text));
ALTER TABLE dpg_catalog."legacy_document" ADD CONSTRAINT "legacy_document_state_check" CHECK ((state = ANY (ARRAY['public'::text, 'price_list'::text, 'not_https'::text])));
ALTER TABLE dpg_catalog."legacy_document" ADD CONSTRAINT "legacy_document_title_check" CHECK ((btrim(title) <> ''::text));
ALTER TABLE dpg_catalog."legacy_export_stage" ADD CONSTRAINT "legacy_export_stage_pkey" PRIMARY KEY (legacy_product_id);
ALTER TABLE dpg_catalog."legacy_export_stage" ADD CONSTRAINT "legacy_export_stage_raw_sha256_check" CHECK ((raw_sha256 ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE dpg_catalog."legacy_export_stage" ADD CONSTRAINT "legacy_export_stage_source_check" CHECK ((jsonb_typeof(source) = 'object'::text));
ALTER TABLE dpg_catalog."legacy_link" ADD CONSTRAINT "legacy_link_match_check" CHECK ((match = ANY (ARRAY['exact'::text, 'adapter_rule'::text, 'review'::text])));
ALTER TABLE dpg_catalog."legacy_link" ADD CONSTRAINT "legacy_link_pkey" PRIMARY KEY (sku_id, legacy_product_id);
ALTER TABLE dpg_catalog."legacy_link" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."legacy_link" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."legacy_link" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."legacy_url_inventory" ADD CONSTRAINT "legacy_url_inventory_pkey" PRIMARY KEY (path);
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_aspect_check" CHECK ((aspect = ANY (ARRAY['4:5'::text, '4:3'::text, '1:1'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_bytes_check" CHECK ((bytes > 0));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_check" CHECK (((product_id IS NOT NULL) OR (sku_id IS NOT NULL)));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_height_check" CHECK ((height > 0));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_hero_grade_check" CHECK ((hero_grade = ANY (ARRAY['A'::text, 'B'::text, 'C'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_hero_grade_kind" CHECK (((hero_grade IS NULL) OR (kind = ANY (ARRAY['hero_master'::text, 'listing_derivative'::text]))));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_kind_check" CHECK ((kind = ANY (ARRAY['photo'::text, 'detail'::text, 'technical_drawing'::text, 'hero_master'::text, 'listing_derivative'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_product_id_sku_id_url_key" UNIQUE NULLS NOT DISTINCT (product_id, sku_id, url);
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_rights_check" CHECK ((rights = ANY (ARRAY['dpg_existing'::text, 'manufacturer_authorized'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_role_check" CHECK ((role = ANY (ARRAY['photo'::text, 'option'::text, 'technical'::text, 'description'::text, 'placeholder'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_sha256_check" CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_source_check" CHECK ((source = ANY (ARRAY['dpg_cdn'::text, 'manufacturer_site'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_status_check" CHECK ((status = ANY (ARRAY['candidate'::text, 'selected'::text, 'excluded'::text])));
ALTER TABLE dpg_catalog."media" ADD CONSTRAINT "media_width_check" CHECK ((width > 0));
ALTER TABLE dpg_catalog."media" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."media" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."media" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_kind_check" CHECK ((kind = ANY (ARRAY['attribute_def'::text, 'attribute_applicability'::text, 'attribute_value'::text, 'content'::text, 'voucher'::text, 'series'::text, 'relation'::text, 'media_meta'::text])));
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_label_check" CHECK (((length(label) >= 1) AND (length(label) <= 160)));
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_manifest_sha256_check" CHECK ((manifest_sha256 ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_manifest_sha256_key" UNIQUE (manifest_sha256);
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_producer_check" CHECK ((producer = ANY (ARRAY['claude'::text, 'codex'::text])));
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_row_count_check" CHECK ((row_count >= 0));
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_status_check" CHECK ((status = ANY (ARRAY['staged'::text, 'applied'::text, 'rejected'::text, 'rolled_back'::text])));
ALTER TABLE dpg_catalog."patch" ADD CONSTRAINT "patch_version_check" CHECK (((length(version) >= 1) AND (length(version) <= 64)));
ALTER TABLE dpg_catalog."patch" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."patch" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."patch" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."patch_row" ADD CONSTRAINT "patch_row_key_check" CHECK ((jsonb_typeof(key) = 'object'::text));
ALTER TABLE dpg_catalog."patch_row" ADD CONSTRAINT "patch_row_payload_check" CHECK ((jsonb_typeof(payload) = 'object'::text));
ALTER TABLE dpg_catalog."patch_row" ADD CONSTRAINT "patch_row_pkey" PRIMARY KEY (patch_id, seq);
ALTER TABLE dpg_catalog."patch_row" ADD CONSTRAINT "patch_row_seq_check" CHECK ((seq >= 0));
ALTER TABLE dpg_catalog."patch_row" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."patch_row" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."patch_row" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."price" ADD CONSTRAINT "price_basis_check" CHECK ((basis = ANY (ARRAY['exact'::text, 'adapter_rule'::text])));
ALTER TABLE dpg_catalog."price" ADD CONSTRAINT "price_check" CHECK (((status = 'valid'::text) = (invalidated_reason IS NULL)));
ALTER TABLE dpg_catalog."price" ADD CONSTRAINT "price_pkey" PRIMARY KEY (sku_id);
ALTER TABLE dpg_catalog."price" ADD CONSTRAINT "price_price_check" CHECK ((price > (0)::numeric));
ALTER TABLE dpg_catalog."price" ADD CONSTRAINT "price_source_check" CHECK ((source = ANY (ARRAY['dpg_hita'::text, 'dpg_manual'::text])));
ALTER TABLE dpg_catalog."price" ADD CONSTRAINT "price_status_check" CHECK ((status = ANY (ARRAY['valid'::text, 'invalidated'::text])));
ALTER TABLE dpg_catalog."price" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."price" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."price" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_check" CHECK (((outcome = ANY (ARRAY['original'::text, 'confirmed'::text, 'updated'::text, 'new'::text])) OR (reason IS NOT NULL)));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_list_price_check" CHECK (((list_price IS NULL) OR (list_price > (0)::numeric)));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_outcome_check" CHECK ((outcome = ANY (ARRAY['original'::text, 'confirmed'::text, 'updated'::text, 'new'::text, 'withdrawn'::text, 'conflict'::text])));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_price_check" CHECK (((price IS NULL) OR (price > (0)::numeric)));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_sale_price_check" CHECK (((sale_price IS NULL) OR (sale_price > (0)::numeric)));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_sku_id_source_observed_at_key" UNIQUE (sku_id, source, observed_at);
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_source_check" CHECK ((source = ANY (ARRAY['dpg_hita'::text, 'dpg_canonical'::text])));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_voucher_vnd_check" CHECK (((voucher_vnd IS NULL) OR (voucher_vnd > 0)));
ALTER TABLE dpg_catalog."price_version" ADD CONSTRAINT "price_version_website_status_check" CHECK (((website_status IS NULL) OR (website_status = ANY (ARRAY['PRICE_VERIFIED'::text, 'CONTACT_VERIFIED'::text, 'DISCONTINUED'::text]))));
ALTER TABLE dpg_catalog."price_version" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."price_version" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."price_version" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_brand_market_product_key_key" UNIQUE (brand, market, product_key);
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_id_brand_market_key" UNIQUE (id, brand, market);
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_kind_check" CHECK ((kind = ANY (ARRAY['item'::text, 'set'::text, 'part'::text, 'kitchen_out_of_scope'::text])));
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_lifecycle_check" CHECK ((lifecycle = ANY (ARRAY['current'::text, 'not_seen'::text, 'archived'::text])));
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_market_check" CHECK ((market ~ '^[A-Z]{2}$'::text));
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."product" ADD CONSTRAINT "product_type48_check" CHECK (((type48 IS NULL) OR (type48 = ANY (ARRAY['T01'::text, 'T02'::text, 'T03.01'::text, 'T03.02'::text, 'T03.03'::text, 'T04.01'::text, 'T04.02'::text, 'T04.03'::text, 'T04.04'::text, 'T04.05'::text, 'T04.06'::text, 'T04.07'::text, 'T05'::text, 'T06.01'::text, 'T06.02'::text, 'T07.01'::text, 'T07.02'::text, 'T08.01'::text, 'T08.02'::text, 'T08.03'::text, 'T08.04'::text, 'T08.05'::text, 'T08.06'::text, 'T08.07'::text, 'T08.08'::text, 'T08.09'::text, 'T08.10'::text, 'T08.11'::text, 'T08.12'::text, 'T09'::text, 'T10.01'::text, 'T10.02'::text, 'T10.03'::text, 'T10.04'::text, 'T10.05'::text, 'T10.06'::text, 'T10.07'::text, 'T10.08'::text, 'T10.09'::text, 'T10.10'::text, 'T10.11'::text, 'T10.12'::text, 'T10.13'::text, 'T10.14a'::text, 'T10.14b'::text, 'T10.14c'::text, 'T10.15'::text, 'T10.16'::text, 'OUT_OF_SCOPE_KITCHEN'::text]))));
ALTER TABLE dpg_catalog."product" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."product" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."product" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."product_series" ADD CONSTRAINT "product_series_pkey" PRIMARY KEY (product_id, series_id);
ALTER TABLE dpg_catalog."product_series" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."product_series" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."product_series" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_check" CHECK (((from_sku_id IS NULL) <> (from_product_id IS NULL)));
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_check1" CHECK (((to_sku_id IS NULL) <> (to_product_id IS NULL)));
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_check2" CHECK (((state <> 'verified'::text) OR (evidence <> '{}'::jsonb)));
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_evidence_check" CHECK ((jsonb_typeof(evidence) = 'object'::text));
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_kind_check" CHECK ((kind = ANY (ARRAY['compatible_with'::text, 'configuration_of'::text, 'part_of'::text, 'paired_with'::text, 'replaces'::text])));
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."relation" ADD CONSTRAINT "relation_state_check" CHECK ((state = ANY (ARRAY['verified'::text, 'candidate'::text])));
ALTER TABLE dpg_catalog."relation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."relation" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."relation" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."series" ADD CONSTRAINT "series_brand_check" CHECK ((brand = ANY (ARRAY['TOTO'::text, 'INAX'::text])));
ALTER TABLE dpg_catalog."series" ADD CONSTRAINT "series_brand_name_key" UNIQUE (brand, name);
ALTER TABLE dpg_catalog."series" ADD CONSTRAINT "series_evidence_check" CHECK ((jsonb_typeof(evidence) = 'object'::text));
ALTER TABLE dpg_catalog."series" ADD CONSTRAINT "series_name_check" CHECK (((length(name) >= 1) AND (length(name) <= 120)));
ALTER TABLE dpg_catalog."series" ADD CONSTRAINT "series_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."series" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."series" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."series" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."sku" ADD CONSTRAINT "sku_id_brand_market_key" UNIQUE (id, brand, market);
ALTER TABLE dpg_catalog."sku" ADD CONSTRAINT "sku_mfr_code_check" CHECK ((mfr_code !~* '#PARENT$'::text));
ALTER TABLE dpg_catalog."sku" ADD CONSTRAINT "sku_msrp_promo_vnd_check" CHECK (((msrp_promo_vnd IS NULL) OR (msrp_promo_vnd > 0)));
ALTER TABLE dpg_catalog."sku" ADD CONSTRAINT "sku_msrp_vnd_check" CHECK (((msrp_vnd IS NULL) OR (msrp_vnd > 0)));
ALTER TABLE dpg_catalog."sku" ADD CONSTRAINT "sku_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."sku" ADD CONSTRAINT "sku_status_check" CHECK ((status = ANY (ARRAY['active'::text, 'held'::text, 'archived'::text])));
ALTER TABLE dpg_catalog."sku" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."sku" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."sku" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."source_document" ADD CONSTRAINT "source_document_authority_check" CHECK ((authority = ANY (ARRAY['manufacturer'::text, 'dpg_legacy'::text])));
ALTER TABLE dpg_catalog."source_document" ADD CONSTRAINT "source_document_content_sha256_check" CHECK ((content_sha256 ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE dpg_catalog."source_document" ADD CONSTRAINT "source_document_kind_check" CHECK ((kind = ANY (ARRAY['product_page'::text, 'catalogue_pdf'::text, 'legacy_export'::text])));
ALTER TABLE dpg_catalog."source_document" ADD CONSTRAINT "source_document_market_check" CHECK ((market ~ '^[A-Z]{2}$'::text));
ALTER TABLE dpg_catalog."source_document" ADD CONSTRAINT "source_document_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."source_document" ADD CONSTRAINT "source_document_url_content_sha256_key" UNIQUE (url, content_sha256);
ALTER TABLE dpg_catalog."source_document" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."source_document" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."source_document" TO "dpg_catalog_rw";
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_amount_vnd_check" CHECK ((amount_vnd > 0));
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_applies_to_check" CHECK ((applies_to = 'retail_cart'::text));
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_check" CHECK (((state = 'valid'::text) OR (reason IS NOT NULL)));
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_pkey" PRIMARY KEY (id);
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_sku_id_key" UNIQUE (sku_id);
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_source_check" CHECK ((source = 'dpg_legacy'::text));
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_stacking_check" CHECK ((stacking = 'single_use'::text));
ALTER TABLE dpg_catalog."voucher" ADD CONSTRAINT "voucher_state_check" CHECK ((state = ANY (ARRAY['valid'::text, 'held'::text, 'conflict'::text])));
ALTER TABLE dpg_catalog."voucher" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rw_all" ON dpg_catalog."voucher" AS PERMISSIVE FOR ALL TO "dpg_catalog_rw" USING (true) WITH CHECK (true);
GRANT INSERT, SELECT, UPDATE, DELETE ON TABLE dpg_catalog."voucher" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."attribute_value_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."change_log_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."code_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."content_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."eligibility_exception_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."exception_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."import_batch_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."import_stage_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."media_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."patch_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."price_version_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."product_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."relation_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."series_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."sku_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."source_document_id_seq" TO "dpg_catalog_rw";
GRANT SELECT, UPDATE, USAGE ON SEQUENCE dpg_catalog."voucher_id_seq" TO "dpg_catalog_rw";
$b$;
END $tm$;

-- Removes only the rows this step inserted; the content drafts themselves (ingest batches 231-235) and all earlier rows stay.
DELETE FROM dpg_catalog.legacy_content_public WHERE evidence->>'plan_step' = 'p06b-legacy-content-010';

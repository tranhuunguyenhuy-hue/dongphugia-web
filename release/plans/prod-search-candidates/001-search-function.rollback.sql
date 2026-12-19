-- Run only after the Worker that calls it is rolled back (the Search Focus Worker reads the views and does not use this function).
DROP FUNCTION IF EXISTS dpg_catalog.read_public_search(text, text[], integer);

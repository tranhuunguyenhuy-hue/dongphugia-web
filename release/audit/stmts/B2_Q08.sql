select c.conrelid::regclass::text as referencing_table, c.conname, c.confdeltype, pg_get_constraintdef(c.oid) as definition,
       count(*) over () as total_rows
from pg_constraint c
where c.contype = 'f' and c.confrelid = 'dpg_app.products'::regclass
order by 1, 2
limit 81

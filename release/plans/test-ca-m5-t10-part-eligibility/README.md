# Project CA M5 T10 part eligibility (TEST only)

This plan extends the existing D07 readiness and eligibility views for one narrow scope: independently saleable `part` SKUs with a valid `T10.*` type. It does not change item/set behavior or add an exception, table, role, grant, or routine.

An eligible part must be active and current; have a name, type, source document, exact or adapter legacy link, exact SKU-level deliverable image, and no attribute or code conflict. A valid price permits `can_buy`; without one, a ready option remains listable and quoteable under the existing quote contract. The same `sku_readiness.data_ready` verdict is used by the status activation guard and public eligibility path.

The SQL step is TEST-only, guarded by the TEST target contract and the applied D07 plans. It replaces only two views while preserving their output columns and the existing public read views, RLS, grants, and security barriers. Rollback restores the reviewed D07 view definitions.

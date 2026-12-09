-- test-commerce-foundation step 2 (TEST only, privileged): the existing TEST-only authenticated login dpg_order_intake_login is re-used as TRANSPORT ONLY for the new dpg_txn namespace (PM disposition on #703).
-- Its two obsolete SET-only memberships (legacy dpg_commerce_intake / dpg_order_intake) are revoked, then exactly one SET-only membership of dpg_txn_intake is granted. Both privilege sets are never held together.
-- No password rotation, no data deletion, no grant to any legacy schema, table or function, no staff/owner role. Production never runs this plan.
revoke dpg_commerce_intake from dpg_order_intake_login;
revoke dpg_order_intake from dpg_order_intake_login;
grant dpg_txn_intake to dpg_order_intake_login with inherit false, set true, admin false;

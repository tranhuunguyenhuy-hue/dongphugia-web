-- Restore the exact previous memberships of the TEST-only login (SET-only, no INHERIT, no ADMIN) and drop the new one. Rolling back after 003-open-gate: roll that step back first.
revoke dpg_txn_intake from dpg_order_intake_login;
grant dpg_commerce_intake to dpg_order_intake_login with inherit false, set true, admin false;
grant dpg_order_intake to dpg_order_intake_login with inherit false, set true, admin false;

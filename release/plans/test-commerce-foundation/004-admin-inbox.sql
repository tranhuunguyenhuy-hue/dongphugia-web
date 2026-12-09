-- test-commerce-foundation step 3 (TEST only): the Admin API database identity (startup role dpg_admin_api_test; function privileges are checked against the CURRENT role,
-- so no SET ROLE is needed) may call exactly the four staff inbox functions. No table, no customer function, no other grant. Production never runs this plan.
grant usage on schema dpg_txn to dpg_admin_api_test;
grant execute on function
  dpg_txn.admin_rfq_list(text, integer, integer), dpg_txn.admin_rfq_get(text), dpg_txn.admin_rfq_set_status(text, text, integer, text),
  dpg_txn.admin_rfq_add_note(text, text, integer, text)
  to dpg_admin_api_test;

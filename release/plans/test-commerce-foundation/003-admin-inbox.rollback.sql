-- Take the inbox access away from the Admin API role again (the RFQ data and functions stay; only this role loses reach).
revoke execute on function
  dpg_txn.admin_rfq_list(text, integer, integer), dpg_txn.admin_rfq_get(text), dpg_txn.admin_rfq_set_status(text, text, integer, text),
  dpg_txn.admin_rfq_add_note(text, text, integer, text)
  from dpg_admin_api_test;
revoke usage on schema dpg_txn from dpg_admin_api_test;

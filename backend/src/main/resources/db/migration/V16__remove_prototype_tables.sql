-- v1.0: remove the v0.1 prototype schema (customers, products, orders, exports, invoices, packing lists,
-- containers, monitoring, documents). No released screen writes to it and every table is empty; the
-- business data lives in the imported source rows, manual registrations and the deadline tables.
-- Refuse to run if any of these tables holds rows, so no data can be lost by this migration.
DO $$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['m_customer','m_product','t_order','t_order_detail','t_export','t_export_item',
      't_invoice','t_invoice_detail','t_packing_list_header','t_export_container','t_packing_list',
      't_export_monitor','t_export_monitor_check','t_document'] LOOP
    EXECUTE format('SELECT count(*) FROM %I', t) INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'V16: % has % rows; prototype tables were not removed', t, n;
    END IF;
  END LOOP;
END $$;

DROP TABLE t_document, t_export_monitor_check, t_export_monitor, t_packing_list, t_export_container,
  t_packing_list_header, t_invoice_detail, t_invoice, t_export_item, t_export, t_order_detail, t_order,
  m_product, m_customer;

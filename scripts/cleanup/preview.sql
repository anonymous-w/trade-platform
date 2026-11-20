\set ON_ERROR_STOP on
-- Read-only inventory. No business records or files are deleted.
CREATE TEMP TABLE cleanup_plan(table_name text,delete_order int);
INSERT INTO cleanup_plan VALUES ('t_business_record_audit',0),('t_deadline_import_row',1),('t_deadline_year',2),('t_deadline_permit',3),('t_deadline_equipment',4),('t_deadline_contract',5),('t_deadline_import',6),('t_invoice_source_row',7),('t_invoice_import_batch',8),('t_packing_source_row',9),('t_packing_import_batch',10),('t_export_registration',11),('t_document',12),('t_export_monitor_check',13),('t_export_monitor',14),('t_packing_list',15),('t_packing_list_header',16),('t_export_container',17),('t_invoice_detail',18),('t_invoice',19),('t_export_item',20),('t_export',21),('t_order_detail',22),('t_order',23),('m_product',24),('m_customer',25);
CREATE TEMP TABLE cleanup_counts(table_name text,delete_order int,row_count bigint);
DO $$ DECLARE r record;n bigint;BEGIN
 FOR r IN SELECT * FROM cleanup_plan ORDER BY delete_order LOOP
  IF to_regclass('public.'||r.table_name) IS NOT NULL THEN EXECUTE format('SELECT count(*) FROM public.%I',r.table_name) INTO n;ELSE n:=NULL;END IF;
  INSERT INTO cleanup_counts VALUES(r.table_name,r.delete_order,n);
 END LOOP;
END $$;
SELECT * FROM cleanup_counts ORDER BY delete_order;
SELECT con.conname,child.relname AS child_table,parent.relname AS parent_table
FROM pg_constraint con JOIN pg_class child ON child.oid=con.conrelid JOIN pg_class parent ON parent.oid=con.confrelid
WHERE con.contype='f' AND (child.relname IN(SELECT table_name FROM cleanup_plan) OR parent.relname IN(SELECT table_name FROM cleanup_plan)) ORDER BY child.relname,parent.relname;
SELECT 'PRESERVE: m_user, role_code/passwords, t_user_management_audit, t_notification, flyway_schema_history, every unlisted table and all file volumes' AS retained;

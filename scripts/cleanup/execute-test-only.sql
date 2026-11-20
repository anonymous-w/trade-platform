\set ON_ERROR_STOP on
-- Only run manually after backup. This file is not a migration or application startup hook.
\if :{?confirm_cleanup}
\else
  \echo 'REFUSED: pass -v confirm_cleanup=DELETE_LISTED_TEST_BUSINESS_DATA after reviewing the plan'
  DO $$ BEGIN RAISE EXCEPTION 'REFUSED: cleanup confirmation is required'; END $$;
\endif
\if :{?backup_verified}
\else
  \echo 'REFUSED: a verified backup is required (-v backup_verified=YES)'
  DO $$ BEGIN RAISE EXCEPTION 'REFUSED: a verified backup is required'; END $$;
\endif
BEGIN;
SELECT set_config('trade.cleanup_confirmation', :'confirm_cleanup', true);
SELECT set_config('trade.backup_verified', :'backup_verified', true);
DO $$ BEGIN
 IF current_database() NOT IN ('trade_workbook_test','trade_feature_test') THEN RAISE EXCEPTION 'REFUSED: only the explicitly named disposable test databases are allowed';END IF;
 IF current_setting('trade.cleanup_confirmation') <> 'DELETE_LISTED_TEST_BUSINESS_DATA' OR current_setting('trade.backup_verified')<>'YES' THEN RAISE EXCEPTION 'REFUSED: confirmation and verified backup are required';END IF;
END $$;
CREATE TEMP TABLE cleanup_plan(table_name text PRIMARY KEY,delete_order int) ON COMMIT DROP;
INSERT INTO cleanup_plan VALUES ('t_business_record_audit',0),('t_deadline_import_row',1),('t_deadline_year',2),('t_deadline_permit',3),('t_deadline_equipment',4),('t_deadline_contract',5),('t_deadline_import',6),('t_invoice_source_row',7),('t_invoice_import_batch',8),('t_packing_source_row',9),('t_packing_import_batch',10),('t_export_registration',11),('t_document',12),('t_export_monitor_check',13),('t_export_monitor',14),('t_packing_list',15),('t_packing_list_header',16),('t_export_container',17),('t_invoice_detail',18),('t_invoice',19),('t_export_item',20),('t_export',21),('t_order_detail',22),('t_order',23),('m_product',24),('m_customer',25);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_constraint fk JOIN pg_class child ON child.oid=fk.conrelid JOIN pg_class parent ON parent.oid=fk.confrelid WHERE fk.contype='f' AND parent.relname IN(SELECT table_name FROM cleanup_plan) AND child.relname NOT IN(SELECT table_name FROM cleanup_plan)) THEN RAISE EXCEPTION 'REFUSED: an unlisted table references a listed table; review dependencies before deleting';END IF;
 IF EXISTS(SELECT 1 FROM cleanup_plan WHERE to_regclass('public.'||table_name) IS NULL) THEN RAISE EXCEPTION 'REFUSED: expected V7 business tables are not all present';END IF;
END $$;
LOCK TABLE public.t_business_record_audit, public.t_deadline_import_row, public.t_deadline_year, public.t_deadline_permit, public.t_deadline_equipment, public.t_deadline_contract, public.t_deadline_import, public.t_invoice_source_row, public.t_invoice_import_batch, public.t_packing_source_row, public.t_packing_import_batch, public.t_export_registration, public.t_document, public.t_export_monitor_check, public.t_export_monitor, public.t_packing_list, public.t_packing_list_header, public.t_export_container, public.t_invoice_detail, public.t_invoice, public.t_export_item, public.t_export, public.t_order_detail, public.t_order, public.m_product, public.m_customer IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE cleanup_preserved(name text PRIMARY KEY,digest text,row_count bigint) ON COMMIT DROP;
INSERT INTO cleanup_preserved SELECT 'm_user',md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY user_id),'')),count(*) FROM m_user t;
INSERT INTO cleanup_preserved SELECT 'flyway_schema_history',md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY installed_rank),'')),count(*) FROM flyway_schema_history t;
INSERT INTO cleanup_preserved SELECT 't_notification',md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY notification_id),'')),count(*) FROM t_notification t;
INSERT INTO cleanup_preserved SELECT 't_user_management_audit',md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY audit_id),'')),count(*) FROM t_user_management_audit t;
DELETE FROM public.t_business_record_audit;
DELETE FROM public.t_deadline_import_row;
DELETE FROM public.t_deadline_year;
DELETE FROM public.t_deadline_permit;
DELETE FROM public.t_deadline_equipment;
DELETE FROM public.t_deadline_contract;
DELETE FROM public.t_deadline_import;
DELETE FROM public.t_invoice_source_row;
DELETE FROM public.t_invoice_import_batch;
DELETE FROM public.t_packing_source_row;
DELETE FROM public.t_packing_import_batch;
DELETE FROM public.t_export_registration;
DELETE FROM public.t_document;
DELETE FROM public.t_export_monitor_check;
DELETE FROM public.t_export_monitor;
DELETE FROM public.t_packing_list;
DELETE FROM public.t_packing_list_header;
DELETE FROM public.t_export_container;
DELETE FROM public.t_invoice_detail;
DELETE FROM public.t_invoice;
DELETE FROM public.t_export_item;
DELETE FROM public.t_export;
DELETE FROM public.t_order_detail;
DELETE FROM public.t_order;
DELETE FROM public.m_product;
DELETE FROM public.m_customer;
DO $$ DECLARE r record;n bigint;h text;BEGIN
 FOR r IN SELECT * FROM cleanup_plan LOOP EXECUTE format('SELECT count(*) FROM public.%I',r.table_name) INTO n;IF n<>0 THEN RAISE EXCEPTION 'Cleanup verification failed for %',r.table_name;END IF;END LOOP;
 SELECT md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY user_id),'')) INTO h FROM m_user t;IF h<>(SELECT digest FROM cleanup_preserved WHERE name='m_user') THEN RAISE EXCEPTION 'Accounts changed; rolled back';END IF;
 SELECT md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY installed_rank),'')) INTO h FROM flyway_schema_history t;IF h<>(SELECT digest FROM cleanup_preserved WHERE name='flyway_schema_history') THEN RAISE EXCEPTION 'Migration history changed; rolled back';END IF;
 SELECT md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY notification_id),'')) INTO h FROM t_notification t;IF h<>(SELECT digest FROM cleanup_preserved WHERE name='t_notification') THEN RAISE EXCEPTION 'Audit notifications changed; rolled back';END IF;
 SELECT md5(coalesce(string_agg(row_to_json(t)::text,'' ORDER BY audit_id),'')) INTO h FROM t_user_management_audit t;IF h<>(SELECT digest FROM cleanup_preserved WHERE name='t_user_management_audit') THEN RAISE EXCEPTION 'Account management history changed; rolled back';END IF;
END $$;
SELECT table_name,0 AS remaining_rows FROM cleanup_plan ORDER BY delete_order;
SELECT name AS preserved_table,row_count FROM cleanup_preserved ORDER BY name;
COMMIT;

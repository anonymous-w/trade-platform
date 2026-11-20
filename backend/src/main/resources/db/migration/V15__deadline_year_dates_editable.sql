-- Yearly monitoring dates can be corrected on screen (edit form / manual registration).
-- Corrections are stored like every other edit, in t_deadline_permit.overrides:
--   yearNDue / yearNPlanned / yearNCompleted  (JSON null = cleared on screen)
-- The view exposes the effective dates under the existing column names, so the list, reminders,
-- detail and audit queries keep working unchanged:
--   * an on-screen date wins over the imported one;
--   * editing only the year's text no longer hides the imported dates (previously it did);
--   * the *_edited flags say which dates were changed on screen.
CREATE OR REPLACE VIEW v_deadline_year AS SELECT y.year_id,
 y.permit_id,
 y.year_no,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Due') THEN CAST(p.overrides->>('year'||y.year_no::text||'Due') AS date) ELSE y.source_due_date END AS source_due_date,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Planned') THEN CAST(p.overrides->>('year'||y.year_no::text||'Planned') AS date) ELSE y.source_planned_date END AS source_planned_date,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Completed') THEN CAST(p.overrides->>('year'||y.year_no::text||'Completed') AS date) ELSE y.source_completed_date END AS source_completed_date,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Text') THEN p.overrides->>('year'||y.year_no::text||'Text') ELSE y.source_text END AS source_text,
 y.manual_planned_date,
 y.manual_completed_date,
 y.manual_status,
 y.manual_notes,
 p.overrides ? ('year'||y.year_no::text||'Due') AS due_edited,
 p.overrides ? ('year'||y.year_no::text||'Planned') AS planned_edited,
 p.overrides ? ('year'||y.year_no::text||'Completed') AS completed_edited
 FROM t_deadline_year y JOIN t_deadline_permit p ON p.permit_id=y.permit_id;

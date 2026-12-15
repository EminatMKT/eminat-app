BEGIN READ ONLY;
SELECT convalidated AS duration_policy_validated FROM pg_constraint
 WHERE conrelid='public.sales_complimentary_benefits'::regclass AND conname='sales_complimentary_benefits_duration_policy';
-- Must be zero: the CHECK (duration_months % 3 = 0 OR custom_policy_required) guarantees it.
SELECT count(*) AS still_violating_without_flag FROM public.sales_complimentary_benefits
 WHERE duration_months % 3 <> 0 AND NOT custom_policy_required;
-- Pre-existing, already-approved drift this migration closed (see its header comment).
SELECT count(*) AS newly_flagged_by_this_migration FROM public.sales_complimentary_benefits
 WHERE duration_months % 3 <> 0 AND custom_policy_required;
-- Legitimate accumulated EXTEND totals (9, 15, 18, ...) must stay usable, not flagged.
SELECT count(*) AS legitimate_extended_totals_not_flagged FROM public.sales_complimentary_benefits
 WHERE duration_months % 3 = 0 AND duration_months NOT IN (3,6,12) AND NOT custom_policy_required;
ROLLBACK;

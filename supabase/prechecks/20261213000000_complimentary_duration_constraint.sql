-- Read-only prerequisite and drift check.
DO $$
DECLARE pending integer; existing_validated boolean;
BEGIN
 IF to_regclass('public.sales_complimentary_benefits') IS NULL
    OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_complimentary_benefits' AND column_name='custom_policy_required')
 THEN RAISE EXCEPTION 'COMPLIMENTARY_BASELINE_MISSING'; END IF;
 SELECT convalidated INTO existing_validated FROM pg_constraint
  WHERE conrelid='public.sales_complimentary_benefits'::regclass AND conname='sales_complimentary_benefits_duration_policy';
 -- Already fully applied: rerunning the migration would fail on CREATE CONSTRAINT (duplicate_object).
 IF existing_validated IS TRUE THEN RAISE EXCEPTION 'DURATION_POLICY_ALREADY_APPLIED'; END IF;
 -- A prior run added the constraint NOT VALID but was interrupted before VALIDATE CONSTRAINT.
 -- The migration's own ADD CONSTRAINT will fail (duplicate_object) in this state; it needs a
 -- one-line forward fix (VALIDATE CONSTRAINT alone), not a rollback - see that file's header.
 IF existing_validated IS FALSE THEN RAISE NOTICE 'DURATION_POLICY_PARTIALLY_APPLIED: constraint exists NOT VALID from a prior incomplete run.'; END IF;
 -- Informational only: this is the exact drift the migration's own UPDATE is designed to close
 -- before adding the CHECK, so a non-zero count here is expected and is not a reason to stop.
 SELECT count(*) INTO pending FROM public.sales_complimentary_benefits WHERE duration_months % 3 <> 0 AND NOT custom_policy_required;
 RAISE NOTICE 'DURATION_POLICY_DRIFT: % row(s) with a non-multiple-of-3 duration_months not yet flagged custom_policy_required.', pending;
END $$;

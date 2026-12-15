-- Schema-only rollback. The migration's UPDATE flags rows with a non-multiple-of-3
-- duration_months as custom_policy_required=true; those flags are NOT reverted here, by design:
--  * every such row was already required to carry that flag by the (still in place, earlier)
--    20261123010000_complimentary_hardening.sql migration's own backfill and runtime checks -
--    this migration's UPDATE only closes drift in that pre-existing requirement, it does not
--    create a new one;
--  * un-flagging them would re-expose rows the current, unrelated-to-this-migration policy
--    already requires to stay custom-locked - a weakening of an existing safeguard, which is
--    out of scope for undoing this specific CHECK constraint.
-- Dropping the constraint is independently safe and fully reversible: it only removes a
-- restriction added in supabase/migrations/20261213000000_complimentary_duration_constraint.sql,
-- it does not alter or depend on any row's data.
BEGIN;
ALTER TABLE public.sales_complimentary_benefits
  DROP CONSTRAINT IF EXISTS sales_complimentary_benefits_duration_policy;
COMMIT;

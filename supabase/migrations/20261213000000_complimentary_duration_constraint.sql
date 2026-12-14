-- Schema-level duration restriction. Today only the TS zod schema (`complimentaryInput`)
-- and the `native_sales_complimentary_issue`/`native_sales_complimentary_action` functions
-- (as of 20261123010000_complimentary_hardening.sql) reject a new or extended
-- `duration_months` outside (3,6,12); the table itself still only has
-- `CHECK(duration_months BETWEEN 1 AND 120)`. A bug in those call sites, a future RPC, or a
-- direct write under `service_role` could still slip a non-standard duration past them.
--
-- This is deliberately NOT `CHECK(duration_months IN (3,6,12))`. Two legitimate, already
-- shipped and QA-tested (scripts/qa/complimentary-hardening.sql) behaviors store a
-- `duration_months` outside that exact set without being an "unapproved custom" benefit:
--  * EXTEND accumulates: each extension's own `p_months` must be in (3,6,12), but the
--    *stored total* (`duration_months+p_months`) is not re-checked against (3,6,12) -- e.g.
--    issue 3, extend 6, and the row's duration_months is a fully-authorized 9.
--  * The 20261123010000 migration's own backfill flags pre-existing rows whose
--    duration_months was never 3/6/12 with `custom_policy_required=true` (unapproved custom
--    policy, intentionally frozen with no activation/approval endpoint -- see that migration's
--    header comment) rather than rewriting their data.
-- A plain `IN (3,6,12)` check would reject every one of those legitimate accumulated
-- durations (9, 15, 18, ...) the day this migration ran, and would also fail outright on any
-- environment that already has a flagged legacy row.
--
-- Every code path that can set or grow `duration_months` only ever adds whole 3/6/12
-- increments (or is explicitly flagged custom), and gcd(3,6,12)=3, so the actual reachable,
-- non-custom invariant is "duration_months is a multiple of 3" -- not "duration_months is
-- exactly 3, 6, or 12". That is what this migration enforces; it is strictly tighter than the
-- existing BETWEEN 1 AND 120 (it now also rejects e.g. 1,2,4,5,7,8,10,11,13...) without
-- touching any value any shipped code path or QA script actually produces.
--
-- We cannot inspect production data from here, so this is written defensively:
--  1) a no-op-if-already-flagged UPDATE closes any gap the 20261123010000 backfill may have
--     missed (e.g. rows written between that migration's two statements in a prior deploy), so
--     the constraint can never fail validation because of a flag that was merely missed;
--  2) the CHECK is added NOT VALID (metadata-only, no table scan, holds the ACCESS EXCLUSIVE
--     lock only briefly) and then validated in a separate VALIDATE CONSTRAINT statement, which
--     takes a SHARE UPDATE EXCLUSIVE lock and scans without blocking concurrent reads/writes --
--     the standard safe pattern for adding a CHECK to a live table.
BEGIN;

UPDATE public.sales_complimentary_benefits
SET custom_policy_required = true
WHERE duration_months % 3 <> 0 AND NOT custom_policy_required;

ALTER TABLE public.sales_complimentary_benefits
  ADD CONSTRAINT sales_complimentary_benefits_duration_policy
  CHECK (duration_months % 3 = 0 OR custom_policy_required) NOT VALID;

ALTER TABLE public.sales_complimentary_benefits
  VALIDATE CONSTRAINT sales_complimentary_benefits_duration_policy;

COMMIT;

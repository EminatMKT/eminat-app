# Corazón Salud: complimentary (free) membership redemption

Enables LILLY to issue complimentary Essential/Plus/Max memberships (3/6/12-month
increments, or validated multiples of 3 thereof via EXTEND) to existing and new
Corazón Salud patients, redeemable through the Portal without payment, with
coverage synchronized back to LILLY. No existing paid membership, renewal, or
QuickBooks flow is modified; a dedicated trigger and automated QA check guard
against complimentary redemptions ever reaching billing.

## Pull requests in this release

Backend (`EminatMKT/eminat-app`), base branch `release/complimentary-scoped-13f39e6d`:

- #223 — core redemption, coverage, identity-linking and billing-guard implementation
- #224 — operational invocation of `native_sales_complimentary_due()` (expiration sweep), on Vercel's native cron under `/api/sales-native/*`
- #225 — database-level duration-multiple-of-3 constraint, real two-session concurrent-redemption test, CI automation of the financial/QBO non-interference check, and identity-linking edge-case fixtures (duplicate-normalized email, archived contact, unmatched email)

Frontend (`EminatMKT/corazon-salud-portal`), base branch `release/complimentary-scoped-bf086efb`:

- #9 — Portal redemption UI, no-payment activation flow, redemption-code handling
- #10 — fixes the `annie` adapter's stale membership-status enum (`wire.ts`) so `suspended`/`revoked` states map correctly instead of failing validation

#224 and #225 touch disjoint files and merge into #223's branch in either order. #10
merges into #9's branch. These intermediate merges are not covered by the `main`
branch ruleset (which targets `refs/heads/main` only); #223 and #9 remain subject
to the full required-CI and required-review gate when they target `main`.

## Database impact

Two migrations, in order:

- `20261123000000_complimentary_memberships.sql` — core schema: `sales_complimentary_benefits`,
  `sales_complimentary_events`, `sales_complimentary_custom_requests`, redemption/expiration
  RPCs (`SECURITY DEFINER`, `service_role`-scoped), unique `code_hash`, row-locking via
  `FOR UPDATE` and `pg_advisory_xact_lock`.
- `20261123010000_complimentary_hardening.sql` — billing-guard trigger
  (`native_sales_complimentary_billing_guard`), reactivation/expiry hardening, custom-duration
  request path.
- `20261213000000_complimentary_duration_constraint.sql` (new in #225) — enforces
  `duration_months` is a multiple of 3 at the database level (not just in application-layer
  `zod` validation), accommodating legitimate `EXTEND` accumulation (3+6=9, etc.), with a
  defensive backfill + `NOT VALID` / `VALIDATE CONSTRAINT` pattern safe for a live table.

Rollback for all three migrations is intentionally restricted once any complimentary
benefit/event row exists (`RAISE EXCEPTION 'POPULATED_HISTORY_REQUIRES_FORWARD_REPAIR'`) —
this is a deliberate safety choice, not an oversight. Once this ships and sees real usage,
recovery from a defect is a forward-fix, not a down-migration.

## Release gates

- [x] Required CI green on #223's and #9's current heads, confirmed at
      `af3f0686ccdcedae7d8dda7239157aae0917cd85` (backend) and
      `35b7a645258ec15fcf8e0ddebf30265a421b70e0` (frontend), after #224/#225/#10 were merged in.
- [ ] Technical human review recorded on #223 and #9 at their final heads (not carried over
      from the pre-consolidation heads — `dismiss_stale_reviews_on_push` applies on `main`).
      - #223: GitHub-enforced via `require_code_owner_review` on the `main` ruleset. The
        touched paths (`/src/`, `/supabase/`, `/.github/workflows/`) are owned by
        **@WSmithDR** per `.github/CODEOWNERS` — their approval is what unblocks the merge
        button; `required_approving_review_count` is separately set to 0, so no second
        non-owner approval is required by GitHub.
      - #9: `corazon-salud-portal` has no branch protection configured (GitHub plan
        limitation, confirmed via a 403 on both the rulesets and classic-protection
        endpoints) — GitHub will not block this merge on review at all. A genuine review
        here is a governance choice, not a platform gate; record who reviewed it anyway.
- [ ] **Fresh pre-migration Supabase recovery point** taken immediately before running these
      migrations against production — the existing Dec 8 native-restore evidence predates this
      schema and does not satisfy this gate on its own.
- [ ] Production `DataMode` for the Corazón Salud Portal confirmed (`annie-*` vs `lilly-*`) via
      a sanitized, read-only ops observation — resolves whether the `annie` adapter path (fixed
      in #10) is live-reachable in production today.
- [ ] Manual release-path decision recorded: the scoped `corazon-ops` VPS controller has no
      deploy/pull verb today (`status`, `nginx-test`, `portal-restart` only); either an
      authorized administrator-operated procedure is used for this release, or a minimal
      deploy verb is added and reviewed first.

## Rollback

Vercel: restore the previous deployment (frontend has no schema dependency issues; the
`annie` adapter fix in #10 is backward compatible with the old enum).

Database: per the hardening migrations' own design, rollback is blocked once complimentary
history exists. A production defect found post-launch is addressed with a forward-fix PR
through the existing reviewed process, not a down-migration.

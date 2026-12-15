# Complimentary memberships — coordinated production release procedure

**Status: EXECUTABLE PROCEDURE, human-operated. Publishing or reading this document
authorizes nothing by itself.** Every numbered action below names who performs it and
what evidence to record. No step in this document may be executed by an automated agent.
Administrator-only steps (DB migration, Vercel env vars, VPS/container commands) are
marked **[ADMIN]**; everything else is verification any authorized reviewer can run.

## Required approvals (precede everything else)

- **Backend PR #223** (head `af3f0686ccdcedae7d8dda7239157aae0917cd85`): GitHub enforces
  `require_code_owner_review` on `main`. CODEOWNERS assigns `/src/`, `/supabase/`, and
  `/.github/workflows/` — everything this release touches — to **@WSmithDR**. Their
  approval is the one GitHub-blocking gate; `required_approving_review_count` is 0, so no
  second non-owner approval is required.
- **Frontend PR #9** (head `35b7a645258ec15fcf8e0ddebf30265a421b70e0`): `corazon-salud-portal`
  has no branch protection configured (plan limitation, confirmed 403 on both the rulesets
  and classic-protection endpoints) — GitHub enforces nothing here. Get and record a genuine
  review anyway; this is a governance decision, not a platform gate.
- An AI-generated assessment is evidence for the reviewer, never a substitute for their
  approval. Do not represent any of the audit/CI work behind this document as the required
  human review.

## Duration contract — verified compatible, re-confirmed, no action needed

Re-checked specifically for whether a backend-reported *extended* duration (9 or 15 months,
from the admin-only EXTEND action) could reach the Portal's `[3,6,12]` validation in
`complimentary-actions.ts` and be wrongly rejected for a patient who already has an
extended membership:

- The Portal's redemption-code endpoint (`POST /api/patient/v1/complimentary` →
  `redeemComplimentary()`, `eminat-app` `src/server/sales-native/complimentary.ts:60`)
  always returns the benefit's **issuance-time** `duration_months` — the value set by
  `native_sales_complimentary_issue`, which is schema-restricted to `[3,6,12]`. EXTEND
  (`native_sales_complimentary_action`) only ever runs afterward, against an
  *already-redeemed* benefit — it never flows through this endpoint, so the redemption
  response can never be 9 or 15.
- The `[3,6,12]` check in `complimentary-actions.ts` is reachable from exactly one place:
  `ComplimentaryForm`, which `membresia/page.tsx` renders only inside the
  `!result.ok && result.error.code === "not_found"` branch — i.e. only for a patient with
  **no** membership yet. Once active, that branch (and the check) is never reached again.
- Displaying an already-active, possibly-extended membership uses a completely different,
  unrestricted path: `complimentaryCoverage()` (`complimentary.ts:68-77`) returns
  `benefit_duration_months` straight from the database with no `[3,6,12]` check, and the
  Portal renders it as plain text (`membresia/page.tsx`: `${membership.benefitDurationMonths}
  meses`).

Verdict: no release-blocking incompatibility, and not merely inferred from "the frontend
never originates a duration" — traced through every place a duration value could reach this
validation, including after an EXTEND. Nothing to change here.

## 1. Pre-migration recovery verification — [ADMIN], blocking

1. Take a **fresh** native Supabase backup immediately before running the migrations — the
   Dec 8 restore test (issue #212) predates this schema and does not satisfy this gate.
2. Restore it to a new throwaway project via the Supabase dashboard ("Restore to new
   project"), the same method **@WSmithDR** already used on Dec 8. The org is on
   **Supabase Pro**, which includes native backups; that Dec 8 run was not reported as
   incurring any additional charge. This has not been independently re-confirmed for a
   second run — **@WSmithDR** (who has actual billing visibility) should check this before
   repeating it, rather than assuming it is free by precedent alone.
3. Confirm row counts match for at least `sales_contacts`, `sales_patients`, and confirm
   `sales_complimentary_benefits` / `sales_complimentary_events` do not yet exist (clean
   slate, since the migration hasn't run against this restore).
4. Delete the throwaway project afterward.
5. Record: backup timestamp, restore-test project id (transient), row-count confirmation,
   who ran it, when. **Do not proceed past this section without that dated record.**

## 2. Merge, migrate, deploy both apps, verify — activation stays off throughout

Merging #223 to `main` triggers an automatic Vercel deployment under the existing
configuration. This is **safe to do before the migrations run**, confirmed by reading the
actual gates in the code — not assumed:

- `nativeSalesEnabled()` reads env var `LILLY_NATIVE_SALES_ENABLED`
  (`src/server/sales-native/release-gate.ts:4`).
- `complimentarySchemaReady()` reads `LILLY_COMPLIMENTARY_SCHEMA_READY`;
  `complimentaryEnabled()` additionally requires `LILLY_COMPLIMENTARY_ENABLED==='true'`
  (`src/server/sales-native/complimentary.ts:6-8`).
- Both are plain string comparisons to `'true'` — **an unset env var is false by default**,
  so a fresh deploy ships completely inert. Every complimentary route checks
  `complimentaryEnabled()` before touching the new tables, and the expiration sweep
  short-circuits on `complimentarySchemaReady()` with a no-op (`SCHEMA_NOT_READY`).
- **One exception to hold in mind:** the membership-PDF/column-selection path is gated
  only by `complimentarySchemaReady()`, not the fuller `complimentaryEnabled()`. **Do not
  set `LILLY_COMPLIMENTARY_SCHEMA_READY=true` until the migrations have actually been
  applied** — setting it early would make that one path query columns that don't exist yet.

**Both flags stay unset/false through every step below, including both deployments. They
are only switched on in the final step of this section, after both applications are live
and the schema is verified — never before.** This directly satisfies: issuance and
redemption stay disabled until both production applications have been deployed, the schema
has been verified, and activation has been explicitly authorized.

Sequence:

1. **[ADMIN]** Merge #223 to `main` (after @WSmithDR's approval) and #9 to `main` (after its
   recorded review). Vercel auto-deploys #223; both feature-flag env vars remain unset/false.
   Confirm the deploy is inert: the complimentary redemption endpoint returns its
   "not enabled" response, not a 500.
2. **[ADMIN]** Run section 1 (fresh backup/restore-test) now, immediately before migrating.
3. **[ADMIN]** Run each migration's own precheck (`supabase/prechecks/<migration>.sql`,
   read-only) immediately before applying it, then apply the three migrations, in order,
   against production: `20261123000000_complimentary_memberships.sql`,
   `20261123010000_complimentary_hardening.sql`,
   `20261213000000_complimentary_duration_constraint.sql`. The third migration's precheck
   also reports (without blocking) how many existing rows have a non-multiple-of-3
   `duration_months` not yet flagged `custom_policy_required` — expected to be the same
   count the hardening migration's own backfill should already have flagged; a non-zero
   count here is the drift this migration's own `UPDATE` closes, not a reason to stop.
   A failed step stops here — inspect before any retry; no automatic retry, no automatic
   restore. A restore decision is a separate, explicit authorized action.
4. Verify the schema landed correctly and nothing else was disturbed. Run **only**:
   - `supabase/checks/complimentary-memberships.sql` — read-only; checks ACL safety on the
     new tables/functions, **and** a real financial invariant across every complimentary
     row that exists: no `sales_memberships` row with `funding_type='COMPLIMENTARY'` may
     have a non-null `sales_payment_id`, a non-zero `amount`, a non-null
     `payment_confirmed_at`, or a null `complimentary_benefit_id`. This is genuinely useful
     in production, not a synthetic-fixture check.
   - `supabase/checks/complimentary-duration-constraint.sql` — read-only; confirms the new
     `CHECK` constraint validated, zero rows violate it, and legitimately accumulated
     EXTEND totals (e.g. 9, 15 months) remain unflagged and usable rather than swept into
     `custom_policy_required` by mistake.

   **Do not run `supabase/checks/annie-sales-empty.sql` or `native-sales-empty.sql` for
   this purpose.** Re-reading them: both assert that whole tables (`sales_organizations`,
   `sales_members`, `sales_leads`, `sales_memberships`, `sales_social_integrations`, etc.)
   have **zero rows** — a CI-only "nothing has touched this fresh Supabase yet" assertion.
   Production already has real organizations, members, and memberships; these checks would
   fail immediately for reasons that have nothing to do with this release and tell you
   nothing about financial non-interference. They do not belong in any production
   verification step.

   **Never run `scripts/qa/complimentary-functional.sql`, `complimentary-hardening.sql`,
   `complimentary-paid-compatibility.sql`, or `complimentary-concurrent-redemption.sh`
   against production** — confirmed by reading them, all four insert (and the concurrency
   script also deletes) synthetic rows; they are CI/ephemeral-Supabase fixtures only.
5. **[ADMIN]** Build and ship the Portal to Hostinger now — section 4 below. Confirm it is
   live and healthy before continuing. (Both applications are now deployed; schema is
   migrated and verified; activation flags are still off.)
6. **[ADMIN]** Only now, with both apps live and step 4's checks passed, explicitly set
   `LILLY_COMPLIMENTARY_SCHEMA_READY=true` in Vercel. Re-check the PDF/membership-column
   path doesn't error.
7. **[ADMIN]** Only now set `LILLY_COMPLIMENTARY_ENABLED=true` and, separately,
   `LILLY_NATIVE_SALES_ENABLED=true` (the expiration-sweep cron). Confirm the cron (from
   #224) is registered in the Vercel dashboard and observe its first real run, not just its
   configuration. This is the one explicit "go live" action in this whole procedure —
   record who did it and when.

## 3. Frontend publication (Hostinger / corazon-salud-portal) — [ADMIN]

Referenced from section 2, step 5.

1. Build the Portal image from `main` (post #9+#10 merge) and push to GHCR.
2. Ship via one of two paths — **record which one was used**:
   - **Path A (preferred): review and merge #7, then use its new `corazon-ops` deploy
     verb.** #7 already proposes build+push to GHCR plus a scoped, exact-match-whitelisted
     deploy verb; #8 is a reviewed patch on top of it. Neither has a recorded review yet.
     This is not "waiting on full CI/CD" — it's the one reviewed mechanism already
     prepared; merging it is the fastest path that stays within what #7/#8 already define.
   - **Path B (this release's chosen path, no code change): an administrator who already
     holds production VPS access outside the scoped `corazon-ops`/`claude-code` accounts**
     runs a **blue-green** sequence — never stop/remove the old container before the new
     one is validated:
     1. `docker pull` the new GHCR image tag.
     2. Start the **new** container on a **separate** temporary port/name — do **not**
        stop or remove the running production container yet.
     3. Health-check the new container directly on its temporary port (readiness + a basic
        page load) until it passes.
     4. Only after it passes: update the nginx upstream to point at the new container's
        port, `nginx -t`, then reload (atomic, zero-downtime).
     5. Confirm live traffic is healthy against the new container.
     6. Only now stop/remove the old container. Keep its image tag recorded (not deleted)
        so a rollback is a single `docker run` back to it plus an nginx reload, not a rebuild.
   This requires no new sudoers entry, no new principal, no infrastructure cost. Do not
   provision new VPS access for this — that is the separate, already-tracked `claude-code`
   read-only request and is unrelated to who performs this step.

## 4. Production `DataMode` confirmation — minimum-access path

Do not make this depend on first provisioning the `claude-code` SSH account; the existing
authorized administrator access already covers this. The minimum needed is a single
sanitized value:

- On Vercel: `vercel env ls` (or dashboard) for whichever variable controls
  `getDataMode()` in `corazon-salud-portal`'s `src/lib/api/environment.ts` — report just
  that one value (e.g. `annie-production` vs `lilly-production`), not a full env dump.
- If it's instead baked into the deployed container's runtime config on Hostinger, the
  administrator doing section 3 can report it from there in the same pass.

The `claude-code` read-only SSH account remains a separate, already-tracked request,
unrelated to this release's critical path.

## 5. Disk capacity / storage reserve — requires administrator observation

Not independently verifiable from source or from GitHub, and not assumed here. Before
section 3, whoever has VPS access should report: available disk space on the Hostinger VPS,
the new image's size delta over the currently running one, and confirmation the existing
single-pinned-container layout (port 3321) has enough headroom to run old+new simultaneously
during the blue-green window.

## 6. Feature activation scope

Confirm the env vars in section 2, step 7, are flipped for the intended environment only
(no per-organization flag exists in the code read so far — org-scoped rollout would be a
new, separately-reviewed change, not assumed here). Confirm patient-notification categories
remain excluded — no notification-provider call was added anywhere in this release.

## 7. Real synchronization acceptance, with correlated financial verification

1. Issue one real complimentary benefit end-to-end against production for a test/internal
   account (not a real patient), using the app's own redemption flow — not a direct DB
   insert. **Record the resulting `contact_id` and the issued membership's `id`** — the
   financial check below needs them.
2. Confirm it appears correctly in both the Corazón Salud Portal and LILLY CRM.
3. Confirm the expiration cron (#224) picks it up correctly after its term, or schedule a
   short-duration synthetic case for same-day verification instead of waiting out a real
   term.
4. **Financial non-interference, correlated to this specific test — not a general count.**
   Re-running section 2 step 4's `complimentary-memberships.sql` only proves no
   complimentary row *anywhere* has drifted; it does not by itself prove *this* test
   produced no payment or invoice. Run these two scoped, read-only queries, substituting the
   `contact_id` recorded in step 1:
   ```sql
   -- Expect exactly one row: funding_type = 'COMPLIMENTARY', sales_payment_id,
   -- amount and payment_confirmed_at all NULL/0.
   SELECT id AS membership_id, funding_type, sales_payment_id, amount, payment_confirmed_at
   FROM public.sales_memberships
   WHERE primary_contact_id = :contact_id;

   -- Expect zero rows: no QuickBooks invoice job was ever created for this contact.
   SELECT id, state, qbo_invoice_id, qbo_invoice_number
   FROM public.sales_qbo_invoice_jobs
   WHERE contact_id = :contact_id;
   ```
   Both are plain `SELECT`s against existing tables (`sales_memberships`,
   `sales_qbo_invoice_jobs` — the latter backs the automatic-invoice flow from
   `20261023220000_native_sales_qbo_automatic_invoice.sql`); neither writes anything.
5. Record pass/fail for every item above before declaring the release complete.

## Rollback

- **Database:** rollback is blocked by design once complimentary history exists
  (`RAISE EXCEPTION 'POPULATED_HISTORY_REQUIRES_FORWARD_REPAIR'`). A defect found after this
  point is handled with a forward-fix PR through the normal reviewed process. The third
  migration's own rollback (`supabase/rollback/20261213000000_complimentary_duration_constraint.sql`)
  is the one exception: it only drops the new `CHECK` constraint, which cannot be unsafe to
  any existing row, so it is not blocked — but it intentionally leaves every
  `custom_policy_required` flag the migration set in place, since each one was already
  required by the (unrelated, untouched) hardening migration. If the constraint is ever left
  `NOT VALID` by an interrupted apply, finish it forward with
  `ALTER TABLE public.sales_complimentary_benefits VALIDATE CONSTRAINT sales_complimentary_benefits_duration_policy;`
  alone — no rollback needed for that case.
- **Vercel:** restore the previous deployment, or simply flip the feature-flag env vars
  back to unset/false — the code is inert without them.
- **Hostinger:** the retained previous container image (section 3, step 2.6) plus an nginx
  reload back to its port.

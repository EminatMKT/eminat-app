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
  approval. Do not represent any of the audit/CI work in this conversation as the required
  human review.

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

## 2. Merge and deploy order — verified safe, explicitly sequenced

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

Sequence:

1. **[ADMIN]** Merge #223 to `main` (after @WSmithDR's approval) and #9 to `main` (after its
   recorded review). Vercel auto-deploys #223; both feature-flag env vars remain unset/false.
   This deploy is inert — confirm this with a request to the complimentary redemption
   endpoint returning its "not enabled" response, not a 500.
2. **[ADMIN]** Run section 1 (fresh backup/restore-test) now, immediately before migrating.
3. **[ADMIN]** Apply the three migrations, in order, against production:
   `20261123000000_complimentary_memberships.sql`,
   `20261123010000_complimentary_hardening.sql`,
   `20261213000000_complimentary_duration_constraint.sql`.
   A failed step stops here — inspect before any retry; no automatic retry, no automatic
   restore. A restore decision is a separate, explicit authorized action.
4. Run **only** these genuinely read-only checks against production to confirm the schema
   landed and nothing else was touched — do **not** run anything else from `scripts/qa/`:
   - `supabase/checks/complimentary-memberships.sql` (table/function privilege checks only)
   - `supabase/checks/annie-sales-empty.sql` (`SELECT count(*)` only)
   - `supabase/checks/native-sales-empty.sql` (`SELECT` only)

   **Never run `scripts/qa/complimentary-functional.sql`, `complimentary-hardening.sql`,
   `complimentary-paid-compatibility.sql`, or `complimentary-concurrent-redemption.sh`
   against production.** All four insert (and the concurrency script also deletes)
   synthetic rows — they are CI/ephemeral-Supabase fixtures only, confirmed by reading
   them, not assumed from their names.
5. **[ADMIN]** Only now set `LILLY_COMPLIMENTARY_SCHEMA_READY=true` in Vercel. Re-check the
   PDF/membership-column path (step above) doesn't error.
6. **[ADMIN]** Only now set `LILLY_COMPLIMENTARY_ENABLED=true` and, separately,
   `LILLY_NATIVE_SALES_ENABLED=true` (the expiration-sweep cron). Confirm the cron (from
   #224) is registered in the Vercel dashboard and observe its first real run, not just its
   configuration.

## 3. Duration contract — verified compatible, no action needed

Confirmed by reading both repos at their final heads: the Portal never submits a duration
value — `complimentary-actions.ts` only validates a *backend-returned* value against
`[3,6,12]` for preview/activation. There is no `EXTEND` or `CUSTOM_REQUEST` code path
anywhere in `corazon-salud-portal`; those remain backend/admin-only. The new DB constraint
("multiple of 3, or `custom_policy_required`") cannot be violated by anything the frontend
originates. No release-blocking incompatibility exists here — nothing to do.

## 4. Frontend publication (Hostinger / corazon-salud-portal) — [ADMIN]

1. Build the Portal image from `main` (post #9+#10 merge) and push to GHCR.
2. Ship via one of two paths — **record which one was used**:
   - **Path A (preferred): review and merge #7, then use its new `corazon-ops` deploy
     verb.** #7 already proposes build+push to GHCR plus a scoped, exact-match-whitelisted
     deploy verb; #8 is a reviewed patch on top of it. Neither has a recorded review yet.
     This is not "waiting on full CI/CD" — it's the one reviewed mechanism already
     prepared; merging it is the fastest path that stays within what #7/#8 already define.
   - **Path B (fallback, no code change — this release's chosen path): an administrator
     who already holds production VPS access outside the scoped `corazon-ops`/`claude-code`
     accounts** runs a **blue-green** sequence — corrected from an earlier draft of this
     runbook, which wrongly allowed stopping the old container before validating the new
     one:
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

## 5. Production `DataMode` confirmation — minimum-access path

Do not make this depend on first provisioning the `claude-code` SSH account. The minimum
needed is a single sanitized value, reportable by **any existing administrator** who
already has access, without granting anyone new access:

- On Vercel: `vercel env ls` (or dashboard) for whichever variable controls
  `getDataMode()` in `corazon-salud-portal`'s `src/lib/api/environment.ts` — report just
  that one value (e.g. `annie-production` vs `lilly-production`), not a full env dump.
- If it's instead baked into the deployed container's runtime config on Hostinger, the
  administrator doing step 4 can report it from there in the same pass.

Only pursue the `claude-code` read-only SSH account as a fallback if no existing
administrator can produce this one value directly.

## 6. Disk capacity / storage reserve — requires administrator observation

Not independently verifiable from source or from GitHub. Before step 4, whoever has VPS
access should report: available disk space on the Hostinger VPS, the new image's size
delta over the currently running one, and confirmation the existing single-pinned-container
layout (port 3321) has enough headroom to run old+new simultaneously during the blue-green
window in step 4. This runbook does not assume a number — record the administrator's actual
reading before proceeding.

## 7. Feature activation scope

Confirm env vars in step 2.6 are flipped for the intended environment only (this release
has no per-organization flag in the code read so far — if org-scoped rollout is required,
that's a new, separately-reviewed change, not assumed here). Confirm patient-notification
categories remain excluded — no notification-provider call was added anywhere in this
release.

## 8. Real synchronization acceptance (not synthetic)

1. Issue one real complimentary benefit end-to-end against production for a test/internal
   account (not a real patient), using the app's own redemption flow — not a direct DB
   insert.
2. Confirm it appears correctly in both the Corazón Salud Portal and LILLY CRM.
3. Confirm the expiration cron (#224) picks it up correctly after its term, or schedule a
   short-duration synthetic case for same-day verification instead of waiting out a real
   term.
4. Re-run the three read-only checks from section 2 step 4 — confirm zero rows in
   `sales_payments`/QBO tables for this test redemption.
5. Record pass/fail for each item before declaring the release complete.

## Rollback

- **Database:** rollback is blocked by design once complimentary history exists
  (`RAISE EXCEPTION 'POPULATED_HISTORY_REQUIRES_FORWARD_REPAIR'`). A defect found after this
  point is handled with a forward-fix PR through the normal reviewed process.
- **Vercel:** restore the previous deployment, or simply flip the feature-flag env vars
  back to unset/false — the code is inert without them.
- **Hostinger:** the retained previous container image (section 4, step 6) plus an nginx
  reload back to its port.

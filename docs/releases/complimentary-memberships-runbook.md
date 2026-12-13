# Complimentary memberships — coordinated production release procedure

**Status: DRAFT PROCEDURE. Publishing this document authorizes nothing by itself.**
Every step below still requires the specific human approval/action it names, in order.
No step in this runbook may be executed by an automated agent.

## 0. Preconditions (must all be true before starting)

- [ ] #223 and #9 merged to `main` (requires: #224/#225 consolidated into #223's branch,
      #10 consolidated into #9's branch, required CI green on `main`-targeting heads,
      and a genuine, non-self, human-recorded GitHub approval on each — see
      `docs/releases/complimentary-memberships.md` for the gate list).
- [ ] Production `DataMode` confirmed (sanitized ops observation, no secrets/PHI exposed).
- [ ] Manual release path decided: either (a) an authorized administrator uses their own
      existing access outside the scoped `corazon-ops` controller, or (b) a reviewed deploy
      verb has been added to that controller and merged. This runbook does not pick one —
      whoever executes step 4 states which path they used.

## 1. Pre-migration recovery verification (blocking — do not skip)

1. Take a **fresh** native Supabase backup/restore-point immediately before running the
   migration (not the Dec 8 one — that predates this schema).
2. Run a restore-test into a throwaway project, same method as the Dec 8 test
   (issue #212), and confirm row counts for at least: `sales_complimentary_benefits`,
   `sales_complimentary_events`, `sales_contacts`, `sales_patients` (if the migration has
   already partially applied anywhere) or confirm the tables don't yet exist (clean slate).
3. Delete the throwaway test project afterward, same as before.
4. Record: backup timestamp, restore-test project id (transient), row-count confirmation,
   who ran it, when.

**Do not proceed past this section without a signed-off, dated entry.**

## 2. Database migration (Production maintainer only)

1. Apply, in order: `20261123000000_complimentary_memberships.sql`,
   `20261123010000_complimentary_hardening.sql`, `20261213000000_complimentary_duration_constraint.sql`.
2. Run `supabase/checks/complimentary-memberships.sql` and
   `scripts/qa/complimentary-paid-compatibility.sql` against production immediately after,
   read-only, to confirm zero unexpected rows in `sales_payments` / QBO tables.
3. A failed step stops here. Inspect before any retry — no automatic retry. Database
   backups are not restored automatically; an authorized recovery decision precedes any
   restore.

## 3. Backend deploy (Vercel)

1. Merge-commit of `main` (containing #223 + corrections) builds and deploys automatically
   per existing Vercel configuration — no new Vercel project, no new environment.
2. Confirm the new cron (`vercel.json`, from #224) is registered and its first scheduled
   run is observed, not just configured.
3. Health check: hit a read-only `sales-native` endpoint post-deploy, confirm 200.

## 4. Frontend publication (Hostinger / corazon-salud-portal)

1. Build the Portal image from the existing `Dockerfile` on `main` (post #9+#10 merge).
2. Ship it via one of two paths — **record which one was used**:
   - **Path A (preferred): review and merge #7, then use its new `corazon-ops` deploy
     verb.** #7 already proposes build+push to GHCR plus a scoped, exact-match-whitelisted
     deploy verb; #8 is a reviewed patch on top of it. Neither has a recorded review yet.
     This is not "waiting for full CI/CD" — it is the one reviewed mechanism already
     prepared for this; merging it is the fastest path that doesn't touch root/sudo scope
     beyond what #7/#8 already define.
   - **Path B (fallback, no code change): an administrator who already holds production
     VPS access outside the scoped `corazon-ops`/`claude-code` accounts manually runs the
     same sequence `corazon-ops`'s prospective verb would run** — `docker pull` the new
     GHCR image tag, stop/remove the old container, start the new one pinned to the
     existing port (3321), `nginx -t`, reload. This requires no new sudoers entry, no new
     principal, and no infrastructure cost; it only uses access that administrator already
     has. Do not provision new VPS access for this — that is a separate, already-tracked
     `claude-code` read-only request and is unrelated to who performs this step.
   Either way: a single pinned container/port, atomic nginx reload, previous container kept
   running until the health check in step 3 passes.
3. Health check before cutover; atomic nginx reload (`nginx -t` clean) before traffic shifts;
   keep the previous container available for immediate rollback.

## 5. Feature activation

1. Confirm `nativeSalesEnabled()` / any feature flag gating this is explicitly turned on
   for the intended organization(s) only — not a blanket global flip.
2. Confirm patient-notification categories remain excluded per the existing vendor-privacy
   restriction (no notification provider call added anywhere in this release).

## 6. Real synchronization acceptance (not synthetic)

1. Issue one real complimentary benefit end-to-end against production for a test/internal
   account (not a real patient), using the app's own redemption flow — not a direct DB insert.
2. Confirm it appears correctly in both the Corazón Salud Portal and LILLY CRM.
3. Confirm expiration sweep (#224's cron) picks it up correctly after its term, OR
   explicitly schedule a short-duration synthetic test case for same-day verification instead
   of waiting out a real 3-month term.
4. Confirm zero rows created in `sales_payments`/QBO tables for this test redemption.
5. Record pass/fail for each of the above before declaring the release complete.

## Rollback

See `docs/releases/complimentary-memberships.md` — database rollback is blocked by design
once history exists; a defect is handled by a forward-fix PR through the normal reviewed
process. Vercel/Hostinger rollback is the previous deployment/container, as in step 3/4.

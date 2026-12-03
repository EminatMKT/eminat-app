# Issue #212 — Proposal: operational admission and responsibilities for LILLY / Corazón Salud

**Status: PROPOSED / REVIEW-ONLY. Not adopted; no Production admission, execution, backup, restore or release is authorized by this document.**

**Release record:** Issue [#212](https://github.com/EminatMKT/eminat-app/issues/212) is the canonical coordination and decision index. This file is its proposed procedure, not an additional approval hierarchy. **Source baseline:** `main` commit `c00c565a9583809ed6616154c4114f1c5ddca766` (merged PR #217). All executable inputs remain those already reviewed and merged in [#216](https://github.com/EminatMKT/eminat-app/pull/216) and [#217](https://github.com/EminatMKT/eminat-app/pull/217). Reuse [#210](https://github.com/EminatMKT/eminat-app/pull/210) / [release-process-proposal.md](release-process-proposal.md) as a **governance proposal, not an already adopted operating policy**.

## 1. Exact proposed decision and compatibility boundary

The proposed decision is to **adopt a single evidence-indexed admission record** for the existing dedicated backup-principal executor. Admission is scoped to the fixed `check`, `provision`, and separately approved `contain` phases, for the four exact reviewed SQL files, exact reviewed revision and target. It is not an authorization for an arbitrary SQL runner, application migrations, password provisioning, encrypted backup, restoration or application release.

**Non-negotiable:** [AGENTS.md](../../AGENTS.md) remains governing. An agent must not edit or dispatch Production workflows, apply Production migrations, use forbidden Production tools, change guard/permissions/protections, or ask a person to perform a forbidden action on its behalf. No direct/force push to `main`. Every permitted repository change is submitted by PR with current eligible independent review and ordinary strict CI and merge gates. Production migrations remain reserved to the authorized Production maintainer and only within an already accepted compliant procedure. There is **no active admitted execution vehicle** established by PR #217, whose `workflow.proposed.yml` is inert; the proposed filename is a binding reference, **not an instruction to install/copy/dispatch it**. Existing Native Sales workflow is not a general-purpose execution path.

**Current disposition: BLOCKED for operational activation** pending an actual independently reviewed, AGENTS-compliant execution/admission vehicle. This documentation PR itself cannot close that blocker. Record a concrete vehicle identifier and exact eligible reviewed revision only when one exists; otherwise preserve BLOCKED with the particular control/authority missing. Never substitute a different tool, account, workflow, SQL editor, or manual operation as a way around the restrictions.

## 2. Named responsibilities and separation of duties

| Responsibility | Accountable identity / scope | Required distinct evidence |
| --- | --- | --- |
| Product/release scope and Production ownership | `EminatMKT` (repository owner, administrator and Production approval controller). Freddy Alexander Crespín Samaniego's accepted LILLY/Corazón Salud maintainer designation is recorded in [Issue #212](https://github.com/EminatMKT/eminat-app/issues/212#issuecomment-7365615094). | Original scope, maintainer designation, protected Production approvals; neither means agent authorization or completed DB work |
| Proposed procedure/PR implementation | `freddyaleexander-lee` (write collaborator), acting only in explicitly permitted source/document preparation | Exact PR head, constrained diff, mandatory checks; no claimed GitHub admin or direct Production authority |
| Independent technical review | `Mathias-r3d-hub`, independently reviews **only this new admission/ownership delta** | Eligible current-head GitHub review, including compatibility assessment; #216/#217 approvals are retained but do not preapprove this new document |
| Provider/DB-security decision | The accountable Production maintainer and designated qualified DB-security decision owner **recorded by name in #212**, with provider support evidence as applicable | Exact target/operator authority and specific effective-risk disposition; identity not inferred merely from a GitHub role |
| Provisioning credential custody | Accountable authorized Production custodian recorded privately; `EminatMKT` owns Production environment approval/configuration controls | Non-sensitive reference proving separate credential, access, lifetime and revocation; no values in GitHub |
| Encrypted-backup recovery | Designated recipient-key custodian and **independent restoration operator**, each recorded by name/responsibility in #212 before operational enablement | Recoverable recipient-key attestation, exact hold/capacity/receiver admission, independent isolated restore/cleanup receipts |
| Final application release | Release lead/owner and required current-head reviewers for portal PR #1 and backend PR #211, under existing protections | Actual recovery and live acceptance receipts, not synthetic evidence or this procedure's approval |

**Account versus person:** the GitHub author `freddyaleexander-lee` and owner/maintainer designation through `EminatMKT` do not automatically prove separate people, independent approval or different Production authority. Mathias supplies independent technical review; Production environment approval remains the existing controller's decision. Do not count author or owner self-review as independent.

## 3. Proposed canonical admission record — one ACCEPTED or BLOCKED decision in #212

The **authorized accountable maintainer** records one decision that references this procedure's *exact accepted revision*, together with all five entries below. Missing entries produce **BLOCKED**, never assumed ACCEPTED. Link immutable original decisions; keep operational secrets and private evidence out of public issue/PR.

| Gate / proposed evidence fields | Required ACCEPTED criteria | Current evidence / state |
| --- | --- | --- |
| **A. Protected execution vehicle** | Specific *existing admissible* protected vehicle/reference, exact reviewed revision, enforced current-main binding, eligible independent review, strict checks, true Production approval, unchanged AGENTS/guards/workflow/branch protections, and explicit allowed phase(s). | PR #217 is merged **source only**; no activated permitted vehicle is evidenced. **BLOCKED**. |
| **B. Provider/operator authority** | Identified same-project PostgreSQL operator, target/connection, provider-supported right to create the exact reviewed customer-owned principal with `BYPASSRLS` and `pg_read_all_data`; same-session identity/TLS/provider capability verification when admission permits; `CREATEROLE` or connection URL alone is insufficient. | Existing Supabase support case `SU-579273` provides general operator guidance for `postgres`, not a project-specific live authority certificate. **UNVERIFIED/BLOCKED**. |
| **C. Private provisioning & backup credential separation** | Named custodian, permitted readers, lifetime/rotation/revocation, dedicated provisioning-only credential stored privately under accepted Production controls; separate disabled-until-cleared backup credential; no schema-admin fallback. | Proposed names in #217, no evidence that protected values and custody have been accepted or configured. **BLOCKED**. |
| **D. Migration accounting and partial failure** | Written exact applied-state ledger/accounting treatment for backup-principal SQL separate from PR #211 app migrations; stop on ambiguous or failed provision/postcheck; inspect actual state before any separately admitted follow-up; no blind retries or automatic ledger repair. Separate protected review/approval for `NOLOGIN` containment; it does not drop the role or terminate sessions. | Runner intentionally does not update migration ledger; policy/reconciliation decision **BLOCKED**. |
| **E. Security and recovery downstream ownership** | Named DB-security decision owner; effective PUBLIC DELETE/TEMPORARY, ordinary SECURITY DEFINER, cron, large-object and remaining read capabilities reviewed on actual identity, accepted risk disposition; recipient-key recovery and independent restore operator; current hold, reserve, receiver and capacity admission. | Isolated SQL validation and independent V2 custody may be reused; live effective permission/recovery evidence and owners/receipts remain **PENDING**. |

**Decision format in Issue #212** (copy as a record only once evidence exists):

- `Disposition: ACCEPTED | BLOCKED`, `decision timestamp`, `accountable maintainer identity`, `reviewed PR/head SHA`, `permitted phases`.
- `A vehicle/ref/exact SHA/status`; `B provider case/exact operator/target/authority/status`; `C private custodian/access/lifetime/reference/status`; `D applied-state/failure/containment reference/status`; `E security/recovery/hold/receiver owners+references/status`.
- `Independent review link`, `Production approval record link (when actually given)`, `remaining blocker / responsible person`.
- An absent or expired mandatory field means `BLOCKED`. A proposed document, merged PR, ordinary CI success, issue comment, or provider generic advisory is never execution acceptance by itself.

## 4. Permitted review-to-operation sequence (no operation authorized here)

1. **Procedure review:** `freddyaleexander-lee` submits this documentary PR to protected `main`. Mathias reviews the new policy/admission boundary only. Existing #216/#217 validations, SQL, custody design, and source approvals remain unchanged. All required CI for this **new PR head** runs normally. Merge alone adopts *documentation*, not an execution vehicle.
2. **Record actual admissible vehicle or BLOCKED:** the accountable maintainer documents the exact conforming independently reviewed mechanism that exists under AGENTS.md and its admitted revision in #212. No such mechanism is evidenced by the currently inert proposal. If absent, halt at BLOCKED; neither a second copy of `workflow.proposed.yml` nor an issue comment activates one.
3. **Provider and custody admission:** record accepted project/operator/BYPASSRLS authority, provisioning-secret custodian/access/lifetime, migration-state accounting and no-retry/failure containment, all through existing protected controls. A later permitted operational action must independently enforce actual same-session identity, fixed target, verify-full TLS/pinned CA, exact-main/SQL hashes and Production approval. No credentials/passwords published or requested here.
4. **Post-provisioning release gates:** only if a compliant separately admitted operation has genuinely completed, record exact live identity, capabilities and residual-risk sign-off. Then enforce specific hold/space/receiver/recipient-key conditions, actual encrypted backup, **independent isolated restoration and cleanup** before PR #1/#211 release approvals and online no-charge acceptance. Do not mark these gates PASS from source or synthetic tests.
5. **Failure:** stop closed; preserve database and evidence, do not run automatic provision retries, role re-creation, ledger repair, automatic restore or unreviewed containment. Accountable maintainers decide and record the next **permitted and separately reviewed** action.

## 5. Evidence that is already complete versus still missing

**Reuse without repeating:** [PR #216](https://github.com/EminatMKT/eminat-app/pull/216) backup package and fixed provisioning SQL; [PR #217](https://github.com/EminatMKT/eminat-app/pull/217) merged fixed executor, independent technical approval and successful exact-head CI; isolated PostgreSQL17.11 SQL result recorded in #212; independent KeePassXC V2 custody evidence recorded there; preserved Corazón Salud feature image. [PR #210](https://github.com/EminatMKT/eminat-app/pull/210) proposes reusable single-record governance; it is not proof of this procedure's adoption.

**Do not infer as completed:** active/accepted execution vehicle, actual approved Production phase, live provider authority and credential configuration, role provisioning or password setup, effective privilege/risk admission, recipient-key recovery, current hold/capacity/receiver admission, actual encrypted production backup, genuine independent restore and cleanup, or backend/portal final release.

## 6. Change impact and reviewer acceptance criteria

This document is the **only added file** in this PR. No changes to `AGENTS.md`, `.github/workflows/`, `scripts/agent-guard/`, PR #217 runner/proposal, Native Sales guard, migrations, application code, service, secrets, keys or deployment configurations. No action is dispatched. New PR CI is required for the new head; prior #216/#217 checks are not rerun manually or misattributed to the new SHA.

Mathias should review whether each mandatory admission boundary is explicit, the ownership/separation is accurate, BLOCKED is honestly preserved until real evidence exists, the process preserves the existing repository/Production constraints, and the document does **not** authorize forbidden activation. The final decision is a normal current-head PR review, not approval of any future Production execution.

**Outcome requested by administrator:** a concrete, reviewable operating admission *proposal* tied to Issue #212 and a distinct, explicit unresolved activation gate — not a claim that the backup is operational.

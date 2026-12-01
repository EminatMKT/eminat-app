# Complimentary-only production release contract

Owner authorization: strictly necessary backward-compatible additive changes for single-use codes, redemption, assigned Essential/Plus/Max coverage, validity periods, duplicate prevention, auditing and activation without payment. No database relocation/replacement, data deletion, destructive downgrade or unrelated financial change is authorized. Existing operational authorization remains valid.

## Exact schema sequence

1. Run the committed precheck for 20261123000000_complimentary_memberships.sql; apply that migration transactionally only through the reviewed production-maintainer process; run complimentary-memberships.sql checks.
2. Run the precheck for 20261123010000_complimentary_hardening.sql; apply it through that same process; run complimentary-hardening.sql checks.

These add complimentary records/columns/functions, audit and authorization guards. The base migration transactionally replaces the existing payment-presence constraint and trigger predicates to admit a linked zero-value complimentary waiver while retaining the existing PAID QBO functions and paid enforcement. This is not a claim that every DDL statement is CREATE-only. No application/user/financial data is deleted. The migration fails closed on expected payment-constraint drift. Verify the exact existing definitions and preserve schema/configuration recovery evidence before execution.

Keep the pre-existing paid invoices/payments/Auth integrations unchanged. No QBO sandbox connection migration, manual-review migration, changed OAuth/client/webhook/token handling, finance-error mapping or reconciliation worker is included. Twenty-two scoped financial paths match current main ca1eafc87a182182b98e5e01512189d9683d68b7 or its absence exactly. The existing QBO callback awaits ssrClient(), and the existing webhook route awaits its promised route params with corresponding test inputs, as required by this branch's Next.js 16 request contracts. Production origin, authentication, signature/realm/body guards, OAuth and payment behavior remain unchanged. Removed additions are removed only from this proposed release tree; no production object or record is removed. All excluded work remains recoverable in parent commit 247ad63c537a9e973d7bb88602623fabeaeca527.

## Preservation and acceptance

Before change: verify a real production backup and independent isolated restoration, baseline drift, paid/Auth/schema invariants and the applicable host reserve/hold scope. Staging backup receipts are not production restoration. Do not remove or override /opt/annie/shared/backup-build-hold.

Deploy compatible backend schema/application before feature enablement, then the correctly sourced Portal candidate through the reviewed blue/green process. The verified f37ee508 image lacks this feature and remains unchanged. Portal feature source is PR #1 commit 19444a172dcc10d4511daca6fa7a03466d8add4f. A new feature image must bind the actual reviewed source, immutable base, build identity, runtime and archive digest. Never relabel the old image or use staging credentials in production.

Acceptance uses authorized synthetic identities and the real Portal to LILLY API to database path: verified signup/login, server-assigned standard plan and term, preview then activation, duplicate/concurrent denial, persisted coverage/audit and no payment/invoice/QBO/subscription side effects. Preserve existing paid records. No charge or provider transaction is required or authorized as a substitute for complimentary acceptance.

Rollback disables new grants/redemptions and restores compatible application/routing while retaining populated additive schema and audit history. The committed SQL rollback refuses populated history; do not force a schema downgrade or restore a whole database over subsequent legitimate writes.

## Execution and review boundary

The scope commit changes repository preparation only. Existing main production safeguards and workflow files are untouched. One eligible approving review and successful strict checks/e2e remain mandatory. Earlier green CI at 247ad63c does not certify the narrowed input; normal PR CI must validate it. No specific developer intermediary is required.

This continuation runs in a cloud workspace, which does not contain the original Mac repository, cached Colima daemon, verified image archive or authenticated local browser connection. GitHub repository preparation is supported here; those existing local artifacts were not copied, rebuilt or replaced. Their availability must be restored through the supported existing Mac execution connection before local build/host operations can be completed. No SSH credential or source archive should be pasted into chat.

## CI compatibility correction

The first narrowed-input CI stopped at typecheck with TS2339 because the restored callback used the current-main synchronous ssrClient() call against this branch's existing asynchronous helper. Awaiting that helper is the only callback delta from main. No sandbox origin, credential, company, reconciliation or financial-state change is restored. New current-head CI must validate this correction; the failed run is not counted as a pass.

The build's generated route validation additionally requires the existing webhook's params to be a Promise. The webhook and its three existing tests retain all behavior/assertions, changing only that async request contract. No webhook financial logic, verifier, realm check or persistence behavior is changed. The earlier narrowed build failure is retained as history; only a passing corrected current-head run may certify the release.

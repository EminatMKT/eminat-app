# Backup-only protected integration — Issue #212

This file takes precedence over historical README role/secret/sizing/installation statements. No active workflow is installed or edited by this change. All existing AGENTS.md hard prohibitions and Production controls remain in force.

## Reused inputs

The 19 effective package entries and SHA256SUMS are byte-identical to private Portal candidate 488111871b21166c2f361944b13e1176f2b7d523. New pure-SQL provisioning/precheck/check/containment files reuse preparation d08e32deeba029714a08d7283d83eac2a4a15079. Original validation JSON is historical/synthetic, not current execution evidence. No application rebuild or completed custody/review repetition is needed.

## Correct current configuration

Only customer-owned lilly_backup_reader may be used. The platform-managed supabase_read_only_user is preserved. Only LILLY_BACKUP_DB_URL in existing Production is the source connection input; LILLY_SALES_SCHEMA_ADMIN_DB_URL remains schema administration only and excluded. Direct or approved same-project session pooler uses port5432/postgres, pinned CA and verify-full TLS. Credentials are never SQL/command-argument/source/log content. Provider-supported private human password entry must first pass its logging/statistics fail-closed validation; failed guards stop before entry.

Read-only default is configurable, not a prohibition on writes. PUBLIC/definer/cron/large-object authority needs actual new-identity verification and specific mitigation/risk acceptance before operational credentials/use. No automatic PUBLIC ACL/service-role alteration or missing-data exclusions are allowed. All patient/Auth/Storage/catalog/ACL/sequence/RLS/ledger, Vault/external-key, large-object and foreign/external recovery obligations remain.

## Provisioning inputs and sequence

supabase/migrations/20261202000000_lilly_backup_reader.sql and matching prechecks/checks/rollback files are backup-principal provisioning inputs, separate from PR211's two application migrations. Check filename/order/conflicts against actual current main. No pre-existing role may be replaced. The pure-SQL wrapper removes the original psql directive; the accepted invocation must still stop on every SQL error. The postcheck certifies structure only, never login/TLS/capabilities/recovery. Containment is NOLOGIN, not DROP or password rollback, and does not terminate existing sessions. A subsequent enablement is a separately reviewed decision.

Independent V2 custody is already attested PASS; do not repeat it or transfer KDBX/Key File. Separate production-backup recipient key/certificate match and independent encrypted-envelope recovery remain required.

After accepted protected integration and maintainer provisioning, validate actual dedicated identity/current_user/session_user, destination, TLS, effective attributes/memberships/capabilities and full recovery scope. Keep operational use disabled until the actual residual-risk disposition is recorded. Preserve current services, data and rollback.

## Admission and execution boundaries

Use the reviewed sequential 23GiB backup/restore lifecycle proposal and 20GiB delivery reserve, actual measured sizes and governing hold/admission decisions; historical 4/8GiB sizing is superseded. Preserve receiver 576MiB envelope, 2GiB retained-store and 21GiB per-member reserve, full23GiB initial admission. These quotas do not promise seven daily retained copies. Do not delete unexpired backups or clear holds to force admission.

workflow.proposed.yml, retention.service.proposed and retention.timer.proposed remain proposals. Their presence is not an installed approved execution mechanism. This PR does not instruct an agent/person to bypass workflow or migration restrictions. The production maintainer must record the accepted compliant integration/admission/execution reference under Issue212 before execution; if the process cannot admit the operation, do not substitute another tool/account or application migration workflow.

Only after real protections/security/recipient-key/capacity/hold gates pass may an accepted protected operation capture the encrypted backup. Require genuinely independent isolated restoration, full verification and cleanup before final application approval. Only then proceed with reviewed compatible complimentary application migrations, preserved backend/image and live no-charge registration/activation acceptance.

## Review and validation scope

Reuse completed Mathias runtime/separation/new-role/residual reviews. Review only the four new SQL provisioning inputs and this integration/base/path/provenance boundary. Runtime checksum verification is appropriate; live SQL/provider provisioning has not been tested here. Source metadata or synthetic tests never certify production recovery. No paid services, new infrastructure or software are introduced.

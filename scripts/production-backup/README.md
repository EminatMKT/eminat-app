# LILLY production backup — protected operator handoff

**Proposal only. No production workflow has been edited, installed or dispatched. No production credential, database or patient record was accessed to prepare this package. No production backup or restoration is claimed.**

The authorized maintainer must introduce this operation through the existing repository process and execute it through the existing GitHub **Production** environment review. The agent does not approve or impersonate that reviewer. Existing staging applications, data, upgrades and rollback procedures remain unchanged.

## Files and installation mapping

| Supplied file | Maintainer-reviewed destination / purpose |
|---|---|
| `workflow.proposed.yml` | Proposed `.github/workflows/production-logical-backup.yml` |
| All files in this package, including the original proposal and checksums | Proposed `scripts/production-backup/` in the reviewed repository branch |
| `backup_job.py`, `common.py`, `catalog.sql`, `supabase-ca.crt` | Protected CI snapshot, read-only capability checks, streaming encryption and delivery |
| `receiver.py`, `common.py` | VPS `/usr/local/lib/lilly-production-backup/`, root-owned, not writable by the receiver account |
| `restore_verify.py`, `cleanup_verifier.py`, `common.py`, `catalog.sql` | Same VPS code directory; root operator only for restore/cleanup |
| `receiver.example.json`, `restore.example.json`, `authorized_keys.example` | Templates with deliberately invalid placeholders; never run unchanged |
| `retention.service.proposed`, `retention.timer.proposed` | Proposed private VPS retention units; not installed by the agent |
| `verify_package.py`, `SHA256SUMS`, `test_handoff.py`, validation reports | Review, integrity and synthetic-only validation evidence |

Review the current main branch and these files together. Preserve the repository's safeguards. Update its operational documentation in the same reviewed branch; do not edit agent guards to make this operation run. The workflow must stay manually triggered, exact-main-only, `environment: Production`, and require the existing approved Production review. It has only `contents: read` and `actions: read`, no write permission, deployment step, artifact upload, automatic retry or migration step. Its concurrency group matches the existing migration group so those workflows do not overlap.

The checkout action is pinned to official v4.2.2 commit `11bd71901bbe5b1630ceea73d27597364c9af683`. The PostgreSQL client/server image is the already used official Supabase 17.12 image, pinned in `common.py`. The job verifies source major version 17 before dumping; an unsupported version stops instead of upgrading production. The CA is the existing verified Supabase root, with a pinned SHA-256. The client uses hostname/certificate verification and a private RAM-backed pgpass file; the connection string is never a command argument or log output.

## Required private destination and keys

Use the existing approved VPS **2.25.126.194**, over its existing authorized SSH transport. These paths are **proposed operator-provisioned paths**, not a claim that they already exist:

| Item | Path / access |
|---|---|
| Encrypted incoming bundles | `/srv/lilly-production-backups/incoming/<backup-id>/`, receiver-owned 0700; files 0600 |
| Recipient private key | `/etc/lilly-production-backup/recipient.key.pem`, root 0600; never sent to GitHub or placed in the archive directory |
| Recipient public certificate | `/etc/lilly-production-backup/recipient.cert.pem`, public encryption material, separate from archives |
| Receiver configuration | `/etc/lilly-production-backup/receiver.json`, root:`lilly-backup-receiver` 0640 |
| Offline restore configuration | `/etc/lilly-production-backup/restore.json`, root 0600 |
| Temporary encrypted verification volume | `/srv/lilly-production-backup-verification/volume.img`, root 0600 |
| Mounted temporary work / PGDATA | `/srv/lilly-production-backup-verification/work`, root 0700; encrypted block device only |
| Temporary volume key | `/run/lilly-backup-verify-keys/disk.key`, root 0600 on a dedicated **noswap** tmpfs; destroyed after verification |
| Minimal verification receipts | `/srv/lilly-production-backups/verification-receipts/`, root 0700; no rows, credentials or source function bodies |

Encryption uses OpenSSL 3 CMS **AES-256-GCM**, with an RSA 3072-or-stronger recipient key and RSA-OAEP/SHA-256 key wrapping. Only the public certificate enters CI. Decryption must authenticate successfully before a plaintext archive is accepted. A plaintext archive hash in the encrypted manifest must also match. Encryption/private signing material is not stored alongside the encrypted archives. The separate SSH receiver key is receive-only transport authentication and cannot decrypt a backup.

Keep the existing Supabase managed backups. This private VPS copy is not an off-site disaster-recovery program. Preserve decryption-key escrow in the organization's approved secret-management process separately from ciphertext, and retain old recipient keys through the expiry of any archives encrypted to them. No existing production key is reset, moved or exported by this proposal.

## VPS receiver setup — authorized operator only

Run on the existing VPS from its verified administrator session, after reviewing/copying this package. Do not change Nginx, DNS, application deployments or database ports. Existing SSH access must already permit the approved GitHub runner; do not weaken the firewall or host-key verification to force a connection.

1. Verify `SHA256SUMS`, install root-owned code into `/usr/local/lib/lilly-production-backup/` (directory 0755, Python files 0644), and create a dedicated `lilly-backup-receiver` system account with a locked password. It needs a valid `/bin/sh` only for OpenSSH's forced command; it receives no general shell permission through its key.
2. Create `/srv/lilly-production-backups` root-owned 0755, and its `incoming` directory owned by that receiver 0700. Create `/etc/lilly-production-backup` root:receiver 0710. Keep the receiver's home and `.ssh` directories root-owned, group receiver, 0750, so the account can read but cannot replace its authorized keys.
3. Generate a new recipient key **on the VPS**, with `umask 077`. If either target exists, stop and preserve it; do not overwrite a key used by retained archives:

```bash
set -euo pipefail
umask 077
test ! -e /etc/lilly-production-backup/recipient.key.pem
test ! -e /etc/lilly-production-backup/recipient.cert.pem
openssl req -x509 -newkey rsa:3072 -nodes \
  -keyout /etc/lilly-production-backup/recipient.key.pem \
  -out /etc/lilly-production-backup/recipient.cert.pem \
  -days 365 -subj '/CN=LILLY private production backup recipient'
chmod 600 /etc/lilly-production-backup/recipient.key.pem
chmod 644 /etc/lilly-production-backup/recipient.cert.pem
openssl x509 -in /etc/lilly-production-backup/recipient.cert.pem -outform DER | sha256sum
```

Confirm the certificate and private key have the same public key, using `openssl x509 -pubkey -noout` and `openssl pkey -pubout`; compare public-key digests without displaying the private key. Put the certificate-DER SHA-256 into `receiver.json` using `receiver.example.json`. The configured destination must be the exact incoming path above.

4. Generate a **dedicated receiver SSH key** in the operator's approved private local store, not a repository: `ssh-keygen -t ed25519 -N '' -f receiver_transport_private_key`. The unattended key is restricted to the forced receiver command and stored only in the approved operator/GitHub secret stores. Put its public key after the exact `restrict,command=...` prefix in `authorized_keys.example`. Install that line in the receiver's `.ssh/authorized_keys`, root:receiver 0640. Do not reuse the VPS root key, an application key, or the ANNIE export key. The receiver accepts only `status` and `receive <strict-backup-id>`; it rejects shell commands, links, path traversal, duplicate names, overwrite and unexpected archive members.
5. Install the proposed retention service/timer as `lilly-production-backup-retention.service/.timer`, run `systemd-analyze verify` on them, then enable/start only this timer. It expires complete encrypted bundles at seven days; the hourly sweep removes them within one hour after expiry. Restore tooling refuses expired bundles. Interrupted ciphertext transfers expire after 24 hours. Root-only source decryption keys are not pruned with archives.

The receiver enforces a 4 GiB dump/bundle budget plus bounded encrypted metadata, an 8 GiB incoming-store quota, and an 8 GiB free-disk reserve. A quota/resource failure stops transfer rather than deleting unexpired backups, resizing infrastructure or interrupting applications. The backup job has a 30-minute timeout and finite read/lock timeouts. Larger or slower databases need a reviewed sizing change; actual production size/permissions are not yet known.

## Protected GitHub configuration — maintainer only

Repository: `EminatMKT/eminat-app`; environment: **Production**. Leave the existing secret and its permissions unchanged:

- Existing secret: `LILLY_SALES_SCHEMA_ADMIN_DB_URL`.
- New restricted transport secret: `LILLY_BACKUP_RECEIVER_SSH_KEY` (dedicated private SSH key for the forced receiver only).
- New public environment variable: `LILLY_BACKUP_RECIPIENT_CERT_PEM` (public certificate, never the private recipient key).
- New public environment variable: `LILLY_BACKUP_SSH_KNOWN_HOSTS` (the existing VPS's independently verified SSH host key line).

Verify the host key through the existing trusted VPS administrator connection or console. Do not trust an unauthenticated `ssh-keyscan` result. Read only `/etc/ssh/ssh_host_ed25519_key.pub`, check its fingerprint, and construct a known_hosts line for `2.25.126.194`. Never copy its private host key.

From the operator's private local store, these commands read files through standard input without putting values in command arguments or logs:

```bash
gh secret set LILLY_BACKUP_RECEIVER_SSH_KEY -R EminatMKT/eminat-app --env Production < receiver_transport_private_key
gh variable set LILLY_BACKUP_RECIPIENT_CERT_PEM -R EminatMKT/eminat-app --env Production < recipient.cert.pem
gh variable set LILLY_BACKUP_SSH_KNOWN_HOSTS -R EminatMKT/eminat-app --env Production < verified_known_hosts
```

Run these only after the maintainer has accepted the receiver destination/key allocation through the existing protected process. The recipient **private** key stays on the VPS. No credential should be pasted into chat or a PR.

Test the dedicated SSH key with `status`: it must return only readiness, the expected public certificate fingerprint, and retention 7 days. Test an unrelated command such as `id`: it must be denied. No new database port or public backup URL should exist. Check the receiver and retention unit permissions before production execution.

## Review, merge, approve and execute

1. The authorized maintainer introduces the installation mapping above on a normal branch, reviews the diff and runs the supplied tests/checksum verification. No protected guard is weakened. Merge through the existing protected process; the agent does not perform this step.
2. Copy the exact reviewed workflow proposal into its destination without changing its bytes. The package verifier checks it against the installed active workflow during CI. If maintainers change any proposal file, they must review the change and regenerate `SHA256SUMS` before merging.
3. Record the resulting exact 40-character `main` commit. An authorized operator manually dispatches the newly installed operation; **do not dispatch an existing schema/apply workflow to make a backup**:

```bash
gh workflow run production-logical-backup.yml -R EminatMKT/eminat-app --ref main -f exact_commit=REVIEWED_MAIN_COMMIT
```

4. The authorized Production reviewer opens the pending run, reviews that exact commit, recipient/destination and scope, and approves it through the existing **Review deployments → Production** gate. The agent does not approve, bypass or impersonate that reviewer. Rejection, missing approval or a SHA mismatch stops execution before the backup step.
5. The job checks receiver readiness before opening a database connection. It validates the exact production ref, session/direct port 5432, TLS, source major 17, expected membership tables/ledger, required SELECT/schema/sequence privileges and RLS visibility. Missing capabilities are reported as object identifiers/privilege kinds, never raw database errors or records. **It adds no grants and makes no production record changes.**
6. A held read-only repeatable-read snapshot is shared by `pg_dump` and all included source table hashes. Hashing streams rows directly into a digest; it does not print/store records in a manifest. Source schemas, constraints, indexes, RLS, grants, function definitions, database/role metadata, database ACLs, event triggers, role/database defaults and migration-table hashes are inside the encrypted manifest. No role passwords are queried. PostgreSQL sequences are non-MVCC counters: restored values are checked against the recorded before/after capture window, not falsely claimed to be snapshot-atomic.
7. The custom-format dump streams directly to authenticated encryption. Only encrypted files and a non-sensitive transport receipt touch runner disk. RAM-backed private credential/error files are removed at job exit; no artifact upload step exists. The VPS receiver verifies ciphertext sizes/hashes and publishes a complete marker without overwriting an earlier bundle.
8. A final `encryptedDelivery: VERIFIED` message means only transfer integrity. It **does not** mean the backup has been independently restored or production can be migrated. Record the run URL, exact commit, backup ID and receipt. Do not repeat a failed run blindly: inspect whether an existing complete bundle was already delivered. New attempts get distinct IDs; do not delete existing backups to force success.

If an extension applies its own data-dump filter, the full source configuration-table hash can deliberately fail verification; an operator must review any required supplemental encrypted export, rather than deleting rows or weakening the comparison. The logical scope follows `pg_dump`: ordinary/partition tables and extension configuration tables are fingerprinted. Extension runtime tables, foreign data and recomputed materialized-view contents are not represented as original source-row hashes. Storage object bytes and external encryption keys are not included. The manifest records these exclusions; any required external data/key/configuration recovery must be verified separately. Real Auth table data is included in the encrypted database archive; it is never used to sign real people into a test application.

## Independent restore — existing VPS, no application testing

The following is an **operator procedure**, not an agent-executed production restore. Use a new disposable container, separate from all staging/recovery databases. Never place production records into a development/test database, connect the copy to applications, expose its port, or use real accounts in a browser.

First verify the complete incoming directory, receipt, ciphertext sizes and SHA-256 values with root-only access. Keep the source ciphertext unchanged. Set `backupId` in a root 0600 `restore.json`; `containerId` will be set only after creating the new verifier. Check free memory and disk. The proposed default is a 12 GiB verification volume with at least 8 GiB host disk remaining after allocation, and at least 1.5 GiB available RAM before starting the capped container. If insufficient, stop; do not remove unrelated files or stop existing services.

### Encrypted temporary workspace

Requirements: existing trusted Docker/cryptsetup/loop-device tools and a kernel supporting tmpfs `noswap`. No package installation, device setup or mount is performed by this package automatically. Run the following setup blocks in the same root Bash session; `set -euo pipefail` makes failed guards stop that session. Do not continue manually after a guard fails. The operator must preserve any pre-existing path/mapper/container and stop rather than overwrite it.

```bash
set -euo pipefail
umask 077
test ! -e /srv/lilly-production-backup-verification/volume.img
test ! -e /dev/mapper/lilly-bak-verify
install -d -m 700 /srv/lilly-production-backup-verification/work
install -d -m 700 /run/lilly-backup-verify-keys
mount -t tmpfs -o noswap,size=1m,mode=0700 tmpfs /run/lilly-backup-verify-keys
openssl rand -out /run/lilly-backup-verify-keys/disk.key 64
fallocate -l 12G /srv/lilly-production-backup-verification/volume.img
chmod 600 /srv/lilly-production-backup-verification/volume.img
VERIFY_LOOP=$(losetup --find --show /srv/lilly-production-backup-verification/volume.img)
```

Before formatting, check that `VERIFY_LOOP` is a newly allocated `/dev/loopN` and that `losetup -n -O BACK-FILE "$VERIFY_LOOP"` is **exactly** the new image file. Do not use a physical disk or an existing mapper:

```bash
set -euo pipefail
[[ "$VERIFY_LOOP" =~ ^/dev/loop[0-9]+$ ]]
test "$(losetup -n -O BACK-FILE "$VERIFY_LOOP")" = /srv/lilly-production-backup-verification/volume.img
cryptsetup luksFormat --batch-mode --type luks2 --key-file /run/lilly-backup-verify-keys/disk.key "$VERIFY_LOOP"
cryptsetup open --key-file /run/lilly-backup-verify-keys/disk.key "$VERIFY_LOOP" lilly-bak-verify
mkfs.ext4 -q /dev/mapper/lilly-bak-verify
mount /dev/mapper/lilly-bak-verify /srv/lilly-production-backup-verification/work
chmod 700 /srv/lilly-production-backup-verification/work
```

`restore_verify.py prepare` checks this exact dedicated encrypted mount. It verifies source ciphertext hashes, decrypts/authenticates both CMS envelopes, checks the dump's original plaintext checksum, validates its custom archive signature, and fully renders/decompresses it to `/dev/null` in a capped network-disabled client before any database restoration:

```bash
python3 /usr/local/lib/lilly-production-backup/restore_verify.py prepare
```

If authentication or archive checks fail, no database restore is accepted. Decryption output is private to the encrypted workspace. Diagnostic bodies are not printed. Never use `--no-owner`, `--no-acl`, disable constraints/RLS, strip archive metadata, or enable a network to force a restore.

### New offline PostgreSQL service

Create only new `work/pgdata` and `work/runtime.env`. Generate a new random **local verifier** password directly into the 0600 runtime file; do not reuse or print any production/staging password. The environment needs `POSTGRES_USER=supabase_admin`, `POSTGRES_DB=postgres`, `POSTGRES_PASSWORD=<new-local-random>`, `PGPASSWORD=<same-new-local-random>`, `POSTGRES_PORT=5432`, `PGPORT=5432`. Generate the random value using Python `secrets` inside the root operator process; never put its actual value in this document, shell history or command arguments.

```bash
set -euo pipefail
python3 - <<'PY_ENV'
from pathlib import Path
import os, secrets
work = Path('/srv/lilly-production-backup-verification/work')
assert os.geteuid() == 0 and work.is_mount()
(work/'pgdata').mkdir(mode=0o700, exist_ok=False)
password = secrets.token_hex(32)
values = {'POSTGRES_USER':'supabase_admin', 'POSTGRES_DB':'postgres',
          'POSTGRES_PASSWORD':password, 'PGPASSWORD':password,
          'POSTGRES_PORT':'5432', 'PGPORT':'5432'}
fd = os.open(work/'runtime.env', os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600)
with os.fdopen(fd, 'w') as out:
    for key, value in values.items():
        out.write(key+'='+value+'\n')
PY_ENV
```

```bash
set -euo pipefail
docker run -d --name lilly-backup-verify-UNIQUE_OPERATOR_ID \
  --network none --memory 512m --memory-swap 512m --cpus 0.25 --pids-limit 128 \
  --security-opt no-new-privileges:true --restart no --log-driver none \
  --env-file /srv/lilly-production-backup-verification/work/runtime.env \
  --mount type=bind,src=/srv/lilly-production-backup-verification/work/pgdata,dst=/var/lib/postgresql/data \
  --label purpose=lilly-production-backup-verification-only \
  supabase/postgres@sha256:32ca70a96e411fde7203ce84b832c69d1a97b82a979008aa317ca85fe5dcfcf3 \
  postgres -D /etc/postgresql -c cron.launch_active_jobs=off -c logging_collector=off \
  -c log_statement=none -c log_min_error_statement=panic -c log_min_messages=panic \
  -c log_parameter_max_length_on_error=0
```

This has no host port, external network, application/key mount or external logging sink. Only the disposable encrypted PGDATA directory is mounted. Record the returned **64-character container ID** in root 0600 `restore.json`. Never substitute an existing production/staging container ID. Wait for that exact new container to become ready.

To permit the source's `pg_cron` extension to be restored into the separate verification database, configure **only this new offline container** and keep job launching disabled:

```bash
docker exec lilly-backup-verify-UNIQUE_OPERATOR_ID psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
  -c "ALTER SYSTEM SET cron.database_name='lilly_backup_verify';"
docker restart lilly-backup-verify-UNIQUE_OPERATOR_ID
```

No production setting is changed. If the pinned image's bootstrap/startup contract, available extension versions or locale differ from the actual archive, stop and record the mismatch. Use a compatible reviewed offline image/foundation; do not remove required extensions or change production tooling to hide it.

### Restore, compare, rollback probe and cleanup

```bash
python3 /usr/local/lib/lilly-production-backup/restore_verify.py restore
python3 /usr/local/lib/lilly-production-backup/restore_verify.py reconcile
python3 /usr/local/lib/lilly-production-backup/restore_verify.py verify
```

The tool guards container identity, pinned image, purpose, network, mounts, memory/swap and scheduler settings. It creates only the fresh `lilly_backup_verify` database and refuses an existing one. It creates missing role identities **without production login passwords**, preserving required role attributes only in the offline environment. It restores with owners/ACLs intact and aborts on any restore error. It inspects the actual public-schema DDL in the archive rather than assuming a table-of-contents entry necessarily creates the schema. `reconcile` restores only owner-issued schema/identity-sequence grants genuinely present in the encrypted source manifest but omitted by pg_dump; it does not broadly grant access or fix unrelated drift.

Verification compares all captured catalog definitions, constraints/indexes/policies/grants, included table row counts and streaming hashes, migration history, sequence capture bounds, role attributes/defaults and the membership graph. A private transaction rollback probe must leave schemas and hashes unchanged. Existing role/default/membership mismatches are a **blocking review item inside the isolated copy**, not permission to alter production or ignore a comparison. Foreign/file/encryption-key dependencies remain separately recorded.

After a verified pass, securely remove the temporary copy immediately:

```bash
python3 /usr/local/lib/lilly-production-backup/cleanup_verifier.py
```

On a failed drill, record only a fixed failure code and clean the failed disposable copy with `cleanup_verifier.py --failed`; it will not label the restore successful. The cleanup tool validates the dedicated container, encrypted mapper, loop-file backing and noswap key mount; removes only that container, unmounts/closes the encrypted volume, detaches its loop, destroys the ephemeral key, and removes the ciphertext volume file. It preserves source encrypted backups and the separate recipient private key. This provides cryptographic erasure instead of claiming that deleting or shredding an SSD plaintext file guarantees erasure. A minimal root-only verification receipt records the cleanup result. If any cleanup guard fails, stop, retain isolation and resolve it before claiming the drill complete.

## Acceptance, release continuation and current blockers

Accept a production backup only after the actual protected run, authenticated delivery/decryption, archive check, independent restore, schema/role/data/ledger checks, rollback probe and secure temporary cleanup have all passed. Record the actual source timestamp, commit, run ID, backup ID, ciphertext hashes and measured recovery duration. A public transport receipt or a synthetic test is not production restoration evidence.

No current source-role capability or actual production backup/restore has been verified. Maintainer review/merge/dispatch, real Production approval, new restricted receiver/key configuration, root recipient key/certificate, verified SSH host key, retention units, resource/tooling checks and the actual operation are still pending. No new paid infrastructure is required by the proposal. No new database privileges should be granted automatically if its preflight fails; report the exact missing object/privilege instead.

After successful production restoration, resume outstanding staging acceptance work and only then the controlled release. Existing gaps include the paid-provider sandbox integration and recurring complimentary-notification processing; elapsed multi-month coverage expiration has SQL-only coverage. Preserve all previous security upgrades, synthetic previews, evidence and non-destructive rollback procedures. This backup operation performs no migration or production application deployment.

## Validation and primary references

Run `python3 -m unittest discover -s scripts/production-backup -p 'test_handoff.py' -v` and `python3 scripts/production-backup/verify_package.py` before install/dispatch. Tests use synthetic bytes and temporary keys only. The separate synthetic PostgreSQL component result, when present, verifies exported-snapshot consistency, archive encryption/integrity and restoration with a later synthetic write excluded. It does not use the production secret or run GitHub Actions, SSH delivery, LUKS provisioning or the production restore.

- [PostgreSQL17 pg_dump: consistency, archive formats and snapshot option](https://www.postgresql.org/docs/17/app-pgdump.html).
- [PostgreSQL snapshot synchronization](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-SNAPSHOT-SYNCHRONIZATION).
- [OpenSSL 3 CMS authenticated encryption](https://docs.openssl.org/3.0/man1/openssl-cms/).
- [GitHub environment review and secret availability](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/review-deployments).

The copied references are implementation guidance; the supplied scripts and actual operator evidence control acceptance. No claim of backup completion is made by this proposal.

-- This migration formally revokes and retires the `lilly_backup_reader` role proposed in
-- 20261202000000_lilly_backup_reader.sql. That proposal was merged to `main`, but
-- `supabase migration list --linked` against production confirmed it was never applied there.
-- A documented business decision settled that this role will never be provisioned: the
-- database platform's own native daily backup (already verified via a real restore test)
-- covers the external-backup use case the role was meant to serve. This migration is the
-- forward-moving record of that decision -- it does not edit or delete the original proposal,
-- which this repo's committed-migrations guard keeps untouched regardless of whether it was
-- ever applied anywhere.
-- Idempotent: safe to run whether or not the role was ever created, in any environment.
-- Sequencing risk: 20261202000000_lilly_backup_reader.sql is still pending/unapplied in
-- production as of this writing. If a production maintainer applies pending migrations as one
-- batch, create-then-drop happens safely within the same session. If applied as two separate
-- operations, the role could transiently exist in production between them. Whoever applies
-- this should apply both migrations together, in the same session.
BEGIN;
SET LOCAL lock_timeout = '1000ms';
SET LOCAL statement_timeout = '10000ms';
DO $revoke$
DECLARE r record;
BEGIN
 SELECT * INTO r FROM pg_catalog.pg_roles WHERE rolname = 'lilly_backup_reader';
 IF NOT FOUND THEN
  RETURN;
 END IF;
 IF r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication THEN
  RAISE EXCEPTION 'BACKUP_ROLE_REVOKE_DRIFT_REQUIRES_REVIEW';
 END IF;
 -- No explicit REVOKE of pg_read_all_data here: DROP ROLE removes the role's memberships on
 -- its own, and an explicit REVOKE would silently no-op if the membership were granted by a
 -- different grantor. The precheck already confirms the membership shape before this runs.
 DROP ROLE lilly_backup_reader;
END;
$revoke$;
COMMIT;

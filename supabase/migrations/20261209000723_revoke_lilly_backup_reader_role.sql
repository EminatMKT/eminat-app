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
 IF EXISTS (
  SELECT 1 FROM pg_catalog.pg_auth_members a
  JOIN pg_catalog.pg_roles parent ON parent.oid = a.roleid
  WHERE a.member = r.oid AND parent.rolname = 'pg_read_all_data'
 ) THEN
  REVOKE pg_read_all_data FROM lilly_backup_reader;
 END IF;
 DROP ROLE lilly_backup_reader;
END;
$revoke$;
COMMIT;

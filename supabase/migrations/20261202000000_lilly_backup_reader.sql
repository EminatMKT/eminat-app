-- PROPOSAL ONLY: protected production-maintainer application after review.
-- No password, alteration of an existing role, or unrelated ACL changes.
BEGIN;
SET LOCAL lock_timeout = '1000ms';
SET LOCAL statement_timeout = '10000ms';
DO $guard$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lilly_backup_reader') THEN
  RAISE EXCEPTION 'BACKUP_ROLE_ALREADY_EXISTS_REQUIRES_REVIEW';
 END IF;
END;
$guard$;
CREATE ROLE lilly_backup_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT BYPASSRLS;
GRANT pg_read_all_data TO lilly_backup_reader;
ALTER ROLE lilly_backup_reader SET default_transaction_read_only = on;
COMMIT;

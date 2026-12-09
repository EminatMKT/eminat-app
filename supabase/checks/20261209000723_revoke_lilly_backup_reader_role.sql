-- READ ONLY structural check: confirms `lilly_backup_reader` does not exist. Does not certify
-- that the role was never provisioned anywhere else before this ran, and does not certify
-- anything about the native platform backup's coverage or restore-test results -- only that,
-- in the database this check runs against, the role is gone (or, just as validly, never
-- existed in the first place).
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10000ms';
SET LOCAL lock_timeout = '1000ms';
DO $check$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lilly_backup_reader') THEN
  RAISE EXCEPTION 'LILLY_BACKUP_READER_ROLE_STILL_PRESENT';
 END IF;
END;
$check$;
SELECT 'ROLE_ABSENCE_ONLY_NOT_CERTIFYING_BACKUP_COVERAGE_OR_PRIOR_PROVISIONING_HISTORY' AS scope;
ROLLBACK;

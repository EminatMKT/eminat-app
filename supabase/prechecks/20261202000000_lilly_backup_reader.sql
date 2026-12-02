-- READ ONLY precheck; no credential or application data.
BEGIN READ ONLY;
SET LOCAL statement_timeout='10000ms';
SET LOCAL lock_timeout='1000ms';
DO $precheck$
BEGIN
 IF current_database()<>'postgres' THEN RAISE EXCEPTION 'BACKUP_DATABASE_MISMATCH'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='lilly_backup_reader') THEN RAISE EXCEPTION 'BACKUP_ROLE_ALREADY_EXISTS_REQUIRES_REVIEW'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='pg_read_all_data') THEN RAISE EXCEPTION 'BACKUP_READ_MEMBERSHIP_UNAVAILABLE'; END IF;
END;
$precheck$;
SELECT 'PRECHECK_ONLY_NOT_PROVISIONING_OR_RISK_ACCEPTANCE' AS scope;
ROLLBACK;

-- READ ONLY precheck: confirms the right database and that, if `lilly_backup_reader` already
-- exists, it matches the shape the original proposal would have created -- so the revoke that
-- follows removes only that role's `pg_read_all_data` membership and the role itself, nothing
-- unexpected layered on top of it. Absence of the role is an expected, passing state here, not
-- an error: the whole point of this change is that the role was never provisioned.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10000ms';
SET LOCAL lock_timeout = '1000ms';
DO $precheck$
DECLARE r record;
BEGIN
 IF current_database() <> 'postgres' THEN
  RAISE EXCEPTION 'BACKUP_REVOKE_DATABASE_MISMATCH';
 END IF;
 SELECT * INTO r FROM pg_catalog.pg_roles WHERE rolname = 'lilly_backup_reader';
 IF NOT FOUND THEN
  RETURN;
 END IF;
 IF r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication THEN
  RAISE EXCEPTION 'BACKUP_ROLE_REVOKE_DRIFT_REQUIRES_REVIEW';
 END IF;
END;
$precheck$;
SELECT 'PRECHECK_ONLY_CONFIRMS_DATABASE_AND_ABSENCE_OF_DRIFT_NOT_PROVISIONING_HISTORY' AS scope;
ROLLBACK;

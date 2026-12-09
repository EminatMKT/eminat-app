-- READ ONLY precheck: confirms the right database and that, if `lilly_backup_reader` already
-- exists, it matches the shape the original proposal would have created -- rolsuper/
-- rolcreaterole/rolcreatedb/rolreplication unset, membership limited to exactly one grant (to
-- `pg_read_all_data`, without admin option) -- so the revoke that follows removes only that
-- role's `pg_read_all_data` membership and the role itself, nothing unexpected layered on top
-- of it. It also confirms `DROP ROLE` can actually succeed: no other object or ACL entry
-- depends on the role (`pg_shdepend`), and the session that will run the migration holds
-- ADMIN OPTION on the role (or is a superuser). Absence of the role is an expected, passing
-- state here, not an error: the whole point of this change is that the role was never
-- provisioned.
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
  RAISE EXCEPTION 'BACKUP_ROLE_REVOKE_PRECHECK_DRIFT_REQUIRES_REVIEW';
 END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_auth_members WHERE member = r.oid) <> 1
    OR NOT EXISTS (
     SELECT 1 FROM pg_catalog.pg_auth_members a
     JOIN pg_catalog.pg_roles parent ON parent.oid = a.roleid
     WHERE a.member = r.oid AND parent.rolname = 'pg_read_all_data' AND NOT a.admin_option
    ) THEN
  RAISE EXCEPTION 'BACKUP_ROLE_REVOKE_MEMBERSHIP_MISMATCH';
 END IF;
 IF EXISTS (
  SELECT 1 FROM pg_catalog.pg_shdepend
  WHERE refclassid = 'pg_catalog.pg_authid'::regclass AND refobjid = r.oid
 ) THEN
  RAISE EXCEPTION 'BACKUP_ROLE_HAS_DEPENDENT_OBJECTS';
 END IF;
 IF NOT (
  (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user)
  OR pg_catalog.pg_has_role(current_user, 'lilly_backup_reader', 'ADMIN')
 ) THEN
  RAISE EXCEPTION 'BACKUP_ROLE_ADMIN_OPTION_MISSING';
 END IF;
END;
$precheck$;
SELECT 'PRECHECK_ONLY_CONFIRMS_DATABASE_SHAPE_DEPENDENCIES_AND_ADMIN_OPTION_NOT_PROVISIONING_HISTORY' AS scope;
ROLLBACK;

-- Containment only, after reviewed application: do not drop role/password/data.
-- Stop future logins; existing sessions are not terminated by this operation.
BEGIN;
SET LOCAL statement_timeout='10000ms';
SET LOCAL lock_timeout='1000ms';
DO $contain$
DECLARE r record;
BEGIN
 SELECT * INTO r FROM pg_catalog.pg_roles WHERE rolname='lilly_backup_reader';
 IF NOT FOUND THEN RAISE EXCEPTION 'BACKUP_ROLE_ABSENT_NOTHING_TO_CONTAIN'; END IF;
 IF r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR NOT r.rolbypassrls THEN RAISE EXCEPTION 'BACKUP_ROLE_DRIFT_REQUIRES_REVIEW'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_auth_members WHERE member=r.oid)<>1 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members a JOIN pg_catalog.pg_roles parent ON parent.oid=a.roleid WHERE a.member=r.oid AND parent.rolname='pg_read_all_data' AND NOT a.admin_option) THEN RAISE EXCEPTION 'BACKUP_ROLE_MEMBERSHIP_DRIFT_REQUIRES_REVIEW'; END IF;
 ALTER ROLE lilly_backup_reader NOLOGIN;
END;
$contain$;
COMMIT;

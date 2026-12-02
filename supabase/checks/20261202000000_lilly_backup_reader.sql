-- READ ONLY structural check, not login/TLS/capability or recovery acceptance.
BEGIN READ ONLY;
SET LOCAL statement_timeout='10000ms';
SET LOCAL lock_timeout='1000ms';
DO $check$
DECLARE r record;
BEGIN
 SELECT * INTO r FROM pg_catalog.pg_roles WHERE rolname='lilly_backup_reader';
 IF NOT FOUND THEN RAISE EXCEPTION 'BACKUP_ROLE_ABSENT'; END IF;
 IF NOT r.rolcanlogin OR NOT r.rolinherit OR NOT r.rolbypassrls OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication THEN RAISE EXCEPTION 'BACKUP_ROLE_ATTRIBUTES_MISMATCH'; END IF;
 IF NOT coalesce('default_transaction_read_only=on'=ANY(r.rolconfig),false) THEN RAISE EXCEPTION 'BACKUP_ROLE_DEFAULT_MISMATCH'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_auth_members WHERE member=r.oid)<>1 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members a JOIN pg_catalog.pg_roles parent ON parent.oid=a.roleid WHERE a.member=r.oid AND parent.rolname='pg_read_all_data' AND NOT a.admin_option) THEN RAISE EXCEPTION 'BACKUP_ROLE_MEMBERSHIP_MISMATCH'; END IF;
END;
$check$;
SELECT 'STRUCTURE_ONLY_OPERATIONAL_USE_REQUIRES_IDENTITY_TLS_RESIDUAL_RISK_AND_RECOVERY_GATES' AS scope;
ROLLBACK;

-- Rollback is intentionally refused. Recreating `lilly_backup_reader` would contradict the
-- documented decision this migration records: the role will never be provisioned, because the
-- database platform's own native daily backup already covers the use case it was proposed for.
-- A mechanical rollback that recreates the role would silently undo that decision rather than
-- reverse a mistake. If this revoke itself ever needs to be undone, that is a new business
-- decision and needs its own reviewed migration -- not this rollback.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10000ms';
SET LOCAL lock_timeout = '1000ms';
DO $rollback$
BEGIN
 RAISE EXCEPTION 'LILLY_BACKUP_READER_REVOKE_IS_NOT_REVERSIBLE_BY_DESIGN';
END;
$rollback$;
ROLLBACK;

-- Rollback is intentionally refused. Recreating `lilly_backup_reader` would contradict the
-- documented decision this migration records: the role will never be provisioned, because the
-- database platform's own native daily backup already covers the use case it was proposed for.
-- A mechanical rollback that recreates the role would silently undo that decision rather than
-- reverse a mistake. If this revoke itself ever needs to be undone, that is a new business
-- decision and needs its own reviewed migration -- not this rollback.
-- This file always raises, by design -- but under plain `psql -f` without `-v ON_ERROR_STOP=1`,
-- that exception does not fail the process (psql keeps going and exits 0). Whoever runs this
-- rollback must invoke psql with `-v ON_ERROR_STOP=1` (or an equivalent) to see it fail loudly.
-- `scripts/backup-principal-provisioning/runner.py` already invokes psql with that exact flag
-- for its own SQL phases, as a precedent -- not changed here, cited only for reference.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10000ms';
SET LOCAL lock_timeout = '1000ms';
DO $rollback$
BEGIN
 RAISE EXCEPTION 'LILLY_BACKUP_READER_REVOKE_IS_NOT_REVERSIBLE_BY_DESIGN';
END;
$rollback$;
ROLLBACK;

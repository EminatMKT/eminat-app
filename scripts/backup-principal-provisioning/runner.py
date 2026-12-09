"""Inert reviewed-mechanism proposal. Production maintainer execution only.

SUPERSEDED, PERMANENTLY DISABLED: the specific role this mechanism was built to provision,
`lilly_backup_reader`, was formally retired by
supabase/migrations/20261209000723_revoke_lilly_backup_reader_role.sql -- a documented decision
that the database platform's own native daily backup (verified via a real restore test) covers
the need instead. This file is kept intact for historical/review record only; see the
unconditional stop at the top of main().
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit

REPO = 'EminatMKT/eminat-app'
PROJECT = 'ruedelunbtaomhrzgelc'
SQL_SOURCE = '24d07f763910dc563d47f50d55a7f11f15f17a07'
NAME = '20261202000000_lilly_backup_reader.sql'
CA_SHA256 = '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7'
HASHES = {
    'prechecks': '609c917de1e8db831e1af79ddcf3beb31898bd97c0b28913258d5d6ea88ca6a2',
    'migrations': 'ac1be088c62fd2e412a59f04ec31587c562a2158ff2fa2092bb54d8fb9eebfcc',
    'checks': 'e451ebf5ac876d82506bc46d15975a4e4ec978903f72dfd2fd289b518f733a65',
    'rollback': 'c0ded493f341647c0477c2184c435e0f2388f5e9de7eaf822ac6719572d06c5d',
}


class Stop(Exception):
    pass


def require(condition, code):
    if not condition:
        raise Stop(code)


def inputs(root, environ):
    phase = environ.get('PROVISIONING_PHASE')
    require(phase in ('check', 'provision', 'contain'), 'PHASE_REJECTED')
    exact = environ.get('PROVISIONING_EXACT_COMMIT', '')
    require(re.fullmatch('[0-9a-f]{40}', exact), 'COMMIT_REJECTED')
    require(environ.get('GITHUB_ACTIONS') == 'true'
            and environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
            and environ.get('GITHUB_REPOSITORY') == REPO
            and environ.get('GITHUB_REF') == 'refs/heads/main'
            and environ.get('GITHUB_SHA') == exact
            and environ.get('GITHUB_WORKFLOW_SHA') == exact
            and environ.get('GITHUB_WORKFLOW_REF') == REPO + '/.github/workflows/backup-principal-provisioning.yml@refs/heads/main',
            'PROTECTED_WORKFLOW_REQUIRED')
    require(environ.get('PROVISIONING_ENVIRONMENT_APPROVED') == 'true', 'PRODUCTION_APPROVAL_REQUIRED')
    for key in ('PROVISIONING_ADMISSION_REFERENCE', 'PROVISIONING_PROVIDER_AUTHORITY_REFERENCE'):
        require(bool(re.fullmatch(r'https://github\.com/EminatMKT/eminat-app/(?:issues/212#issuecomment-[0-9]+|pull/[0-9]+(?:#issuecomment-[0-9]+)?)', environ.get(key, ''))),
                'REVIEWED_ADMISSION_REFERENCES_REQUIRED')
        require(environ.get(key) == environ.get('ACCEPTED_' + key), 'ACCEPTED_REFERENCE_BINDING_REQUIRED')
    sql = {}
    for kind, expected in HASHES.items():
        p = root / 'supabase' / kind / NAME
        require(not p.is_symlink(), 'SQL_SYMLINK_REJECTED')
        data = p.read_bytes()
        require(hashlib.sha256(data).hexdigest() == expected, 'SQL_PIN_MISMATCH')
        sql[kind] = data.decode('utf-8')
    ca = root / 'scripts/production-backup/supabase-ca.crt'
    require(not ca.is_symlink() and hashlib.sha256(ca.read_bytes()).hexdigest() == CA_SHA256, 'CA_PIN_MISMATCH')
    operator = environ.get('PROVISIONING_OPERATOR_ROLE', '')
    require(bool(re.fullmatch('[a-z_][a-z0-9_]{0,62}', operator)), 'EXACT_PROVIDER_OPERATOR_REQUIRED')
    require(operator not in ('lilly_backup_reader', 'supabase_read_only_user', 'anon', 'authenticated', 'service_role'), 'OPERATOR_ROLE_REJECTED')
    try:
        url = urlsplit(environ.get('LILLY_BACKUP_PROVISIONING_DB_URL', ''))
        require(url.scheme == 'postgresql' and url.hostname == 'db.' + PROJECT + '.supabase.co'
                and url.port == 5432 and url.path == '/postgres'
                and not url.query and not url.fragment, 'EXACT_DIRECT_TARGET_REQUIRED')
        require(unquote(url.username or '') == operator, 'OPERATOR_IDENTITY_MISMATCH')
        password = unquote(url.password or '')
        require(bool(password) and not any(c in password for c in '\x00\r\n'), 'PRIVATE_PROVISIONING_CREDENTIAL_REQUIRED')
    except Stop:
        raise
    except Exception:
        raise Stop('CONNECTION_REJECTED') from None
    # Do not inherit service files, libpq overrides, startup files, or other secrets.
    env = {'PATH': os.defpath, 'HOME': '/nonexistent', 'LANG': 'C.UTF-8',
           'PGHOST': url.hostname, 'PGPORT': '5432', 'PGDATABASE': 'postgres',
           'PGUSER': operator, 'PGPASSWORD': password, 'PGSSLMODE': 'verify-full',
           'PGSSLROOTCERT': str(ca), 'PGGSSENCMODE': 'disable', 'PGCONNECT_TIMEOUT': '10',
           'PGAPPNAME': 'lilly-backup-principal-provisioning',
           'PGOPTIONS': '-c statement_timeout=10000 -c lock_timeout=1000'}
    return phase, exact, sql, env, operator


def program(phase, sql, operator):
    # Admission and selected files share ONE TLS-authenticated psql session.
    # Operator is strictly an identifier, never a caller-controlled SQL expression.
    guard = """BEGIN READ ONLY;
DO $admission$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'%s' OR session_user<>current_user THEN
  RAISE EXCEPTION 'PROVISIONING_IDENTITY_MISMATCH';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl AND version IN ('TLSv1.2','TLSv1.3')) THEN
  RAISE EXCEPTION 'PROVISIONING_TLS_REQUIRED';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole)) THEN
  RAISE EXCEPTION 'PROVISIONING_ROLE_MANAGEMENT_AUTHORITY_MISSING';
 END IF;
END;
$admission$;
ROLLBACK;
""" % operator
    if phase == 'check':
        return guard + sql['prechecks']
    if phase == 'contain':
        return guard + sql['rollback']
    return guard + sql['prechecks'] + sql['migrations'] + sql['checks']


def main():
    # SUPERSEDED: lilly_backup_reader, the role this mechanism provisions, was formally
    # retired by supabase/migrations/20261209000723_revoke_lilly_backup_reader_role.sql --
    # native platform backup (verified via a real restore test) covers the need instead. This
    # mechanism must never actually run again, regardless of any future wiring, admitted
    # inputs or governance disposition. Unconditional: no environment variable or input can
    # bypass this.
    require(False, 'ROLE_PROPOSAL_SUPERSEDED_BY_NATIVE_BACKUP_DECISION')
    # No command-line URL, arbitrary path or SQL entry point is offered.
    require(sys.argv[1:] == [], 'ARGUMENTS_REJECTED')
    root = Path(__file__).resolve().parents[2]
    phase, exact, sql, env, operator = inputs(root, os.environ)
    require(subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip() == exact, 'CHECKOUT_MISMATCH')
    require(subprocess.run(['git', 'status', '--porcelain'], capture_output=True, text=True, check=True).stdout == '', 'DIRTY_CHECKOUT_REJECTED')
    result = subprocess.run(['psql', '-X', '-q', '--no-password', '-v', 'ON_ERROR_STOP=1'],
                            input=program(phase, sql, operator), env=env,
                            capture_output=True, text=True, timeout=90)
    # Never relay SQL/psql errors, connection strings, role settings or raw output.
    require(result.returncode == 0, 'PROVISIONING_SQL_FAILED_STOP_INSPECT_BEFORE_RETRY')
    print(json.dumps({'status': 'PASS_' + phase.upper(), 'commit': exact, 'sqlSource': SQL_SOURCE,
                      'sqlSha256': HASHES, 'passwordConfigured': False,
                      'operationalUseApproved': False, 'recoveryVerified': False}))


if __name__ == '__main__':
    try:
        main()
    except Stop as exc:
        print(json.dumps({'status': 'STOP', 'reason': str(exc)}))
        sys.exit(1)
    except Exception:
        print(json.dumps({'status': 'STOP', 'reason': 'DETAILS_SUPPRESSED_NO_AUTOMATIC_RETRY'}))
        sys.exit(1)

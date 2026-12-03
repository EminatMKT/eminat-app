"""Offline tests for the NEW executor guards. No SQL, network or application build."""
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('provisioning', Path(__file__).with_name('runner.py'))
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class Guards(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temp.name)
        cls.original = runner.HASHES.copy()
        cls.ca = runner.CA_SHA256
        import hashlib
        # Only synthetic inert text; this test never repeats the accepted SQL run.
        for kind in runner.HASHES:
            p = cls.root / 'supabase' / kind / runner.NAME
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text('-- synthetic ' + kind + '\n')
            runner.HASHES[kind] = hashlib.sha256(p.read_bytes()).hexdigest()
        ca = cls.root / 'scripts/production-backup/supabase-ca.crt'
        ca.parent.mkdir(parents=True)
        ca.write_text('synthetic certificate bytes')
        runner.CA_SHA256 = hashlib.sha256(ca.read_bytes()).hexdigest()

    @classmethod
    def tearDownClass(cls):
        runner.HASHES.clear()
        runner.HASHES.update(cls.original)
        runner.CA_SHA256 = cls.ca
        cls.temp.cleanup()

    def env(self):
        commit = 'a' * 40
        admission = 'https://github.com/EminatMKT/eminat-app/issues/212#issuecomment-123'
        authority = 'https://github.com/EminatMKT/eminat-app/issues/212#issuecomment-456'
        return {'PROVISIONING_PHASE': 'check', 'PROVISIONING_EXACT_COMMIT': commit,
                'GITHUB_ACTIONS': 'true', 'GITHUB_EVENT_NAME': 'workflow_dispatch',
                'GITHUB_REPOSITORY': runner.REPO, 'GITHUB_REF': 'refs/heads/main',
                'GITHUB_SHA': commit, 'GITHUB_WORKFLOW_SHA': commit,
                'GITHUB_WORKFLOW_REF': runner.REPO + '/.github/workflows/backup-principal-provisioning.yml@refs/heads/main',
                'PROVISIONING_ENVIRONMENT_APPROVED': 'true',
                'PROVISIONING_ADMISSION_REFERENCE': admission,
                'ACCEPTED_PROVISIONING_ADMISSION_REFERENCE': admission,
                'PROVISIONING_PROVIDER_AUTHORITY_REFERENCE': authority,
                'ACCEPTED_PROVISIONING_PROVIDER_AUTHORITY_REFERENCE': authority,
                'PROVISIONING_OPERATOR_ROLE': 'postgres',
                'LILLY_BACKUP_PROVISIONING_DB_URL': 'postgresql://postgres:synthetic@db.ruedelunbtaomhrzgelc.supabase.co:5432/postgres'}

    def test_rejects_each_missing_gate(self):
        for key in self.env():
            with self.subTest(key=key):
                env = self.env()
                del env[key]
                with self.assertRaises(runner.Stop):
                    runner.inputs(self.root, env)

    def test_wrong_targets_and_injected_options_rejected(self):
        for url in ('postgresql://postgres:x@other.supabase.co:5432/postgres',
                    'postgresql://postgres:x@db.ruedelunbtaomhrzgelc.supabase.co:6543/postgres',
                    'postgresql://postgres:x@db.ruedelunbtaomhrzgelc.supabase.co:5432/postgres?sslmode=disable',
                    'postgresql://postgres:x@db.ruedelunbtaomhrzgelc.supabase.co:5432/other',
                    'postgresql://postgres:x@aws-0-us-east-1.pooler.supabase.com:5432/postgres'):
            with self.subTest(url=url):
                env = self.env()
                env['LILLY_BACKUP_PROVISIONING_DB_URL'] = url
                with self.assertRaises(runner.Stop):
                    runner.inputs(self.root, env)

    def test_mismatched_operator_and_reference_rejected(self):
        for key, value in [('PROVISIONING_OPERATOR_ROLE', 'lilly_backup_reader'),
                           ('PROVISIONING_OPERATOR_ROLE', "postgres';SELECT 1;--"),
                           ('ACCEPTED_PROVISIONING_ADMISSION_REFERENCE', 'different'),
                           ('GITHUB_WORKFLOW_SHA', 'b' * 40),
                           ('GITHUB_REF', 'refs/heads/proposal')]:
            env = self.env()
            env[key] = value
            with self.assertRaises(runner.Stop):
                runner.inputs(self.root, env)

    def test_no_inherited_libpq_or_secret_fallback(self):
        env = self.env()
        env.update(PGSERVICE='untrusted', PGOPTIONS='-c ssl=off', LILLY_SALES_SCHEMA_ADMIN_DB_URL='must-not-be-used')
        _, _, _, pg, _ = runner.inputs(self.root, env)
        self.assertNotIn('PGSERVICE', pg)
        self.assertNotIn('LILLY_SALES_SCHEMA_ADMIN_DB_URL', pg)
        self.assertEqual(pg['PGSSLMODE'], 'verify-full')
        self.assertEqual(pg['PGGSSENCMODE'], 'disable')

    def test_hash_and_ca_corruption_stop(self):
        for kind in runner.HASHES:
            with patch.dict(runner.HASHES, {kind: '0' * 64}):
                with self.assertRaises(runner.Stop): runner.inputs(self.root, self.env())
        with patch.object(runner, 'CA_SHA256', '0' * 64):
            with self.assertRaises(runner.Stop): runner.inputs(self.root, self.env())

    def test_only_fixed_phase_files_after_same_session_admission(self):
        sql = {k: '\n-- ' + k + '\n' for k in runner.HASHES}
        for phase, expected in [('check', ['prechecks']), ('provision', ['prechecks', 'migrations', 'checks']), ('contain', ['rollback'])]:
            program = runner.program(phase, sql, 'postgres')
            self.assertIn('pg_stat_ssl', program)
            self.assertIn('session_user<>current_user', program)
            self.assertIn("version IN ('TLSv1.2','TLSv1.3')", program)
            for kind in sql:
                self.assertEqual(sql[kind] in program, kind in expected)
            if phase == 'provision':
                self.assertLess(program.index(sql['prechecks']), program.index(sql['migrations']))
                self.assertLess(program.index(sql['migrations']), program.index(sql['checks']))


if __name__ == '__main__':
    unittest.main()

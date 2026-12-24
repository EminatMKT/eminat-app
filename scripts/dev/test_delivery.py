"""Safety regressions for fixed stages, source binding and passive postchecks."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import types
import unittest
from unittest.mock import patch

import delivery as tool


class DeliveryTests(unittest.TestCase):
    def test_whole_diff_routing_keeps_sensitive_domains(self):
        cases = {
            'supabase/migrations/add.sql': 'database',
            'src/shared/auth/permissions/index.ts': 'authentication',
            'src/features/native-sales/invoice.ts': 'payment',
            'src/features/medical/export.ts': 'clinical-data',
            '.github/workflows/ci.yml': 'infrastructure',
            'AGENTS.md': 'infrastructure',
            'docs/governance/release-process-proposal.md': 'governance',
        }
        for path, category in cases.items():
            with self.subTest(path=path):
                result = tool.classify(['src/features/ui/button.tsx', path])
                self.assertIn(category, result['categories'])
                self.assertEqual(result['suggestedClass'], 'sensitive')
                self.assertFalse(result['riskAccepted'])
        self.assertEqual(tool.classify(['unknown-entry'])['suggestedClass'], 'unknown')
        self.assertEqual(tool.classify(['src/components/button.tsx'])['suggestedClass'], 'ordinary-candidate')

    def test_rename_cannot_hide_old_sensitive_path(self):
        with patch.object(tool.evidence, 'run', side_effect=[
            b'src/auth/old.ts\0src/ui/new.ts\0', b'', b'',
        ]) as run:
            paths = tool.changed_paths(Path('.'), 'a' * 40)
        self.assertIn('authentication', tool.classify(paths)['categories'])
        self.assertIn('--no-renames', run.call_args_list[0].args[0])
        self.assertIn('a' * 40 + '...HEAD', run.call_args_list[0].args[0])
        with self.assertRaises(ValueError):
            tool.changed_paths(Path('.'), '--output=other')

    def test_environment_drops_live_secrets_and_startup_code(self):
        with patch.dict(os.environ, {
            'SUPABASE_SECRET_KEY': 'private', 'STRIPE_SECRET_KEY': 'private',
            'NODE_OPTIONS': '--require=untrusted', 'LILLY_PATIENT_API_BASE_URL': 'https://wrong.example',
        }):
            env = tool.local_environment('lilly')
            self.assertEqual(env['SUPABASE_SECRET_KEY'], 'dummy-service-role-key')
            for name in ['STRIPE_SECRET_KEY', 'NODE_OPTIONS', 'LILLY_PATIENT_API_BASE_URL']:
                self.assertNotIn(name, env)
        portal = tool.local_environment('portal')
        self.assertEqual(portal['PORTAL_DATA_MODE'], 'unavailable')
        self.assertNotIn('SUPABASE_SECRET_KEY', portal)

    def test_checkout_identity_and_runtime_env_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'package.json').write_text(json.dumps({'name': 'eminat-app'}))
            tool.assert_checkout('lilly', root)
            with self.assertRaises(ValueError):
                tool.assert_checkout('portal', root)
            (root / '.env.production.local').write_text('PRIVATE=value')
            with self.assertRaises(ValueError):
                tool.assert_checkout('lilly', root)

    def test_stages_keep_all_units_and_portal_bundle_guard(self):
        commands = tool.stage_commands('lilly', 'validate')
        self.assertIn(['node', 'node_modules/vitest/vitest.mjs', 'run'], commands)
        self.assertTrue(any('src/**/*.css' in c for c in commands))
        self.assertEqual(tool.stage_commands('portal', 'build')[-1],
                         ['node', 'scripts/verify-production-bundle.mjs'])
        for stage in ['deploy', 'merge', 'sql', 'workflow', 'backup']:
            with self.assertRaises(ValueError):
                tool.stage_commands('lilly', stage)

    def test_failed_stage_stops_without_raw_output(self):
        executed = []
        def execute(command, **kwargs):
            executed.append(command)
            self.assertTrue(kwargs['capture_output'])
            return subprocess.CompletedProcess(command, 1, b'private-value', b'private-error')
        with patch.object(tool, 'assert_checkout'), patch.object(
                tool.evidence, 'fingerprint', return_value='fingerprint'):
            result = tool.execute_stage('lilly', Path('.'), 'validate', execute)
        self.assertEqual(len(executed), 1)
        self.assertEqual(result['status'], 'BLOCKED')
        self.assertNotIn('private-value', json.dumps(result))

    def test_source_change_and_timeout_cannot_pass(self):
        execute = lambda command, **kwargs: subprocess.CompletedProcess(command, 0, b'', b'')
        with patch.object(tool, 'assert_checkout'), patch.object(
                tool.evidence, 'fingerprint', side_effect=['before', 'after']):
            result = tool.execute_stage('lilly', Path('.'), 'build', execute)
        self.assertEqual(result['status'], 'BLOCKED')
        def timeout(command, **kwargs):
            raise subprocess.TimeoutExpired(command, 600)
        with patch.object(tool, 'assert_checkout'), patch.object(
                tool.evidence, 'fingerprint', return_value='same'):
            result = tool.execute_stage('lilly', Path('.'), 'build', timeout)
        self.assertEqual(result['status'], 'BLOCKED')

    def test_probe_pins_exact_public_login_and_retains_no_body(self):
        class Response:
            code = 200
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self, limit):
                self.limit = limit
                return b'private-body'
        for app in tool.TARGETS:
            response = Response()
            with patch.object(tool.urllib.request, 'build_opener') as build:
                build.return_value.open.return_value = response
                result = tool.production_probe(app)
            request = build.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url, tool.TARGETS[app]['origin'] + '/login')
            self.assertEqual(request.get_method(), 'GET')
            self.assertIsNone(request.data)
            self.assertFalse(request.has_header('Cookie'))
            self.assertEqual(response.limit, 1024 * 1024 + 1)
            self.assertFalse(result['deployedIdentityVerified'])
            self.assertFalse(result['authenticatedAcceptance'])
            self.assertNotIn('private-body', json.dumps(result))
            self.assertIsInstance(build.call_args.args[0], tool.evidence.NoRedirect)

    def test_unavailable_transport_is_blocked(self):
        with patch.object(tool.urllib.request, 'build_opener', side_effect=OSError('private')):
            result = tool.production_probe('portal')
        self.assertEqual(result['status'], 'BLOCKED')
        self.assertNotIn('private', json.dumps(result))

    def test_commit_status_does_not_claim_served_sha(self):
        get = lambda endpoint, root: [{'sha': 'a' * 40, 'statuses': [
            {'id': 9, 'context': 'Vercel', 'state': 'failure'},
            {'id': 10, 'context': 'Vercel', 'state': 'success', 'target_url': 'https://vercel.com/reference'},
        ]}]
        result = tool.deployment_status('EminatMKT/eminat-app', 'a' * 40, Path('.'), get)
        self.assertEqual(result['commitStatus'], 'success')
        self.assertEqual(result['statusId'], 10)
        self.assertFalse(result['servedSHAVerified'])
        self.assertFalse(result['liveAliasVerified'])
        with self.assertRaises(ValueError):
            tool.deployment_status('EminatMKT/eminat-app', 'b' * 40, Path('.'), get)
        with self.assertRaises(ValueError):
            tool.deployment_status('Other/project', 'a' * 40, Path('.'), get)

    def record_fixture(self, dirty=False, gh_head=None):
        options = types.SimpleNamespace(validate=False, build=False, github=True, post_release=False)
        config = {'application': 'lilly', 'releaseId': 'release-1', 'baseSHA': 'b' * 40,
                  'repository': 'EminatMKT/eminat-app', 'pullRequest': 214}
        def run(command, root):
            if command[1:3] == ['rev-parse', 'HEAD']: return b'a' * 40
            if command[1] == 'status': return b' M src/dirty.ts' if dirty else b''
            return b''
        gh = {'head': gh_head or 'a' * 40, 'base': 'b' * 40, 'requiredCI': 'PASS'}
        return options, config, run, gh

    def test_dirty_or_different_source_does_not_inherit_ci(self):
        for dirty, head in [(True, None), (False, 'c' * 40)]:
            options, config, run, gh = self.record_fixture(dirty, head)
            with patch.object(tool.evidence, 'run', side_effect=run), patch.object(
                    tool.evidence, 'github_evidence', return_value=gh):
                result = tool.safe_record(Path('.'), config, {}, options)
            self.assertEqual(result['requiredCI'], 'BLOCKED')

    def test_one_record_preserves_decisions_without_authorizing(self):
        options, config, run, gh = self.record_fixture()
        decision = [{'reference': 'existing-original-decision', 'status': 'accepted'}]
        previous = {'classification': 'PRIVATE', 'releaseId': 'release-1',
                    'humanDecisions': decision, 'integrationAuthorized': True,
                    'localStages': {'build': {'status': 'PASS'}}}
        with patch.object(tool.evidence, 'run', side_effect=run), patch.object(
                tool.evidence, 'github_evidence', return_value=gh):
            result = tool.safe_record(Path('.'), config, previous, options)
        self.assertEqual(result['humanDecisions'], decision)
        self.assertEqual(result['localStages'], {})
        self.assertEqual(result['requiredCI'], 'PASS')
        for key in ['integrationAuthorized', 'releaseAuthorized', 'productionExecutionAuthorized']:
            self.assertFalse(result[key])
        previous['releaseId'] = 'different-release'
        with self.assertRaises(ValueError):
            tool.safe_record(Path('.'), config, previous, options)


if __name__ == '__main__':
    unittest.main()

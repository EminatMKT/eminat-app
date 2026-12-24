#!/usr/bin/env python3
"""One private delivery record; fixed local checks and passive verification only.

Reuse collect_iteration.py for source fingerprints, private writes and GitHub
evidence. Never merge, deploy, mutate workflows, authenticate patients, run SQL,
activate providers, or treat this record as approval. Default is plan-only.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.error
import urllib.request
from datetime import datetime, timezone

import collect_iteration as evidence

TARGETS = {
    'lilly': {
        'origin': 'https://app.stratixsolutions.us',
        'package': 'eminat-app',
        'delivery': 'reviewed-main-to-existing-vercel-project',
        'database': 'existing-lilly-supabase-only',
    },
    'portal': {
        'origin': 'https://portal.corazonsalud.health',
        'package': 'corazon-salud-patient-portal',
        'delivery': 'existing-vps-maintainer-controlled-release',
        'database': 'none; server-only LILLY Patient API; ANNIE rollback only',
    },
}
SENSITIVE = {
    'database': r'(^supabase/|\.sql$|(^|/)(prisma|migrations?)/)',
    'authentication': r'(auth|permission|session|middleware|origin|rbac|rls)',
    'payment': r'(payment|billing|invoice|qbo|quickbooks|stripe|renewal|membership)',
    'clinical-data': r'(patient|medical|clinical|research|household)',
    'infrastructure': r'(^\.github/|(^|/)(Dockerfile|docker-compose[^/]*|vercel\.json|nginx[^/]*)$|^scripts/(migration|agent-guard)/|(^|/)(AGENTS\.md|\.githooks|\.codex|\.claude)(/|$)|(^|/)(package[^/]*\.json|pnpm-lock\.yaml|next\.config[^/]*)$)',
    'governance': r'^docs/governance/',
}
SHA = r'[0-9a-f]{40}'


def now():
    return datetime.now(timezone.utc).isoformat()


def classify(paths):
    """Advisory whole-diff routing, including old names; never a risk acceptance."""
    categories = sorted(name for name, pattern in SENSITIVE.items()
                        if any(re.search(pattern, p, re.I) for p in paths))
    unknown = [p for p in paths if not (
        p.startswith(('src/', 'e2e/', 'scripts/dev/', 'docs/', 'public/'))
        or any(re.search(pattern, p, re.I) for pattern in SENSITIVE.values()))]
    return {
        'suggestedClass': 'sensitive' if categories else ('unknown' if unknown else 'ordinary-candidate'),
        'categories': categories, 'changedPathCount': len(set(paths)),
        'qualifiedReviewStillRequired': True, 'riskAccepted': False,
        'basis': 'whole PR diff including rename sources; filename hints only',
    }


def changed_paths(root, base):
    if not re.fullmatch(SHA, base):
        raise ValueError('Use the exact full reviewed base SHA')
    # Whole branch delta, not just the last commit. Working and untracked changes
    # are included as well. NUL output retains both sides of renames conservatively.
    committed = evidence.run(['git', 'diff', '--name-only', '--no-renames', '-z', base + '...HEAD'], root)
    working = evidence.run(['git', 'diff', '--name-only', '--no-renames', '-z', 'HEAD'], root)
    untracked = evidence.run(['git', 'ls-files', '-z', '--others', '--exclude-standard'], root)
    return sorted(set(os.fsdecode(p) for p in (committed + working + untracked).split(b'\0') if p))


def assert_checkout(app, root):
    package = json.loads((root / 'package.json').read_text())
    if package.get('name') != TARGETS[app]['package']:
        raise ValueError('Application does not match this checkout')
    # Next loads these automatically even after inherited secrets are removed.
    # Refuse real env files rather than risk using a Production provider.
    env_files = [p for p in root.glob('.env*') if p.is_file()
                 and not p.name.endswith(('.example', '.sample', '.template'))]
    if env_files:
        raise ValueError('Use an isolated checkout without runtime .env files')


def local_environment(app):
    # No inherited provider credentials, NODE_OPTIONS, startup hooks or DB URL.
    env = {k: os.environ[k] for k in ['PATH', 'HOME', 'TMPDIR', 'SystemRoot']
           if k in os.environ}
    env.update({'CI': 'true', 'TZ': 'America/Guayaquil',
                'NEXT_TELEMETRY_DISABLED': '1'})
    if app == 'lilly':
        env.update({
            'NEXT_PUBLIC_APP_ENV': 'local',
            'NEXT_PUBLIC_SUPABASE_URL': 'http://127.0.0.1:54321',
            'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': 'dummy-anon-key',
            'SUPABASE_SECRET_KEY': 'dummy-service-role-key',
            'RESEND_API_KEY': 're_dummy_key',
            'NEXT_BUILD_DIR': '.next-verify',
        })
    else:
        env.update({'PORTAL_APP_ENV': 'local', 'PORTAL_DATA_MODE': 'unavailable'})
    return env


def stage_commands(app, stage):
    node = ['node']
    if stage == 'validate':
        commands = []
        if app == 'portal':
            commands.append(node + ['node_modules/next/dist/bin/next', 'typegen'])
        commands += [
            node + ['node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false'],
            node + (['node_modules/next/dist/bin/next', 'lint'] if app == 'lilly'
                    else ['node_modules/eslint/bin/eslint.js', '.']),
        ]
        if app == 'lilly':
            commands.append(node + ['node_modules/stylelint/bin/stylelint.mjs', 'src/**/*.css'])
        return commands + [node + ['node_modules/vitest/vitest.mjs', 'run']]
    if stage == 'build':
        commands = [node + ['node_modules/next/dist/bin/next', 'build']]
        if app == 'portal':
            commands.append(node + ['scripts/verify-production-bundle.mjs'])
        return commands
    raise ValueError('Only fixed local validation/build stages are executable')


def execute_stage(app, root, stage, execute=subprocess.run):
    assert_checkout(app, root)
    commands = stage_commands(app, stage)
    before = evidence.fingerprint(root, commands)
    results = []
    for command in commands:
        try:
            result = execute(command, cwd=root, env=local_environment(app),
                             capture_output=True, timeout=600)
            results.append({'command': command, 'exitCode': result.returncode,
                            'outputSha256': hashlib.sha256(result.stdout + result.stderr).hexdigest()})
            if result.returncode:
                break
        except (OSError, subprocess.TimeoutExpired):
            results.append({'command': command, 'exitCode': None, 'failure': 'UNAVAILABLE_OR_TIMEOUT'})
            break
    stable = before == evidence.fingerprint(root, commands)
    return {'status': 'PASS' if stable and len(results) == len(commands)
            and all(r['exitCode'] == 0 for r in results) else 'BLOCKED',
            'sourceUnchanged': stable, 'fingerprint': before, 'reused': False,
            'observedUTC': now(), 'results': results, 'rawOutputSaved': False}


def production_probe(app):
    """A single public login GET. No cookies, redirects, data/API/worker routes."""
    url = TARGETS[app]['origin'] + '/login'
    try:
        opener = urllib.request.build_opener(evidence.NoRedirect())
        try:
            response = opener.open(urllib.request.Request(url, method='GET'), timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read(1024 * 1024 + 1)
            status = 'PASS' if response.code == 200 and len(body) <= 1024 * 1024 else 'BLOCKED'
            return {'url': url, 'status': status, 'httpStatus': response.code,
                    'bodySha256': hashlib.sha256(body).hexdigest(), 'observedUTC': now(),
                    'tlsVerified': True, 'redirectsFollowed': False,
                    'responseBodySaved': False, 'authenticatedAcceptance': False,
                    'deployedIdentityVerified': False}
    except (OSError, ValueError):
        return {'url': url, 'status': 'BLOCKED', 'reason': 'TRANSPORT_UNAVAILABLE',
                'observedUTC': now(), 'authenticatedAcceptance': False,
                'deployedIdentityVerified': False}


def deployment_status(repository, sha, root, get=evidence.gh_get):
    if repository != 'EminatMKT/eminat-app' or not re.fullmatch(SHA, sha):
        raise ValueError('Unsupported deployment source')
    payload = get(f'repos/{repository}/commits/{sha}/status', root)[0]
    if payload.get('sha') != sha:
        raise ValueError('Deployment status source mismatch')
    candidates = [s for s in payload.get('statuses', []) if s.get('context') == 'Vercel']
    latest = max(candidates, key=lambda s: s['id']) if candidates else None
    # A successful commit status is not proof of the live alias or served build.
    return {'sourceSHA': sha, 'commitStatus': latest.get('state') if latest else 'missing',
            'statusId': latest.get('id') if latest else None,
            'deploymentReference': latest.get('target_url') if latest else None,
            'liveAliasVerified': False, 'servedSHAVerified': False, 'observedUTC': now()}


def safe_record(root, config, previous, options):
    app = config['application']
    if app not in TARGETS or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', config['releaseId']):
        raise ValueError('Invalid application or non-sensitive release ID')
    if previous.get('classification', 'PRIVATE') != 'PRIVATE':
        raise ValueError('Only private canonical records may be updated')
    if previous.get('releaseId', config['releaseId']) != config['releaseId']:
        raise ValueError('Do not reuse a different release record')
    head = evidence.run(['git', 'rev-parse', 'HEAD'], root).decode().strip()
    dirty = bool(evidence.run(['git', 'status', '--porcelain', '--untracked-files=normal'], root).strip())
    if not re.fullmatch(SHA, head):
        raise ValueError('Invalid local source')
    paths = changed_paths(root, config['baseSHA'])
    # Retain original decisions as references, never rewrite them as fresh approval.
    record = {
        'classification': 'PRIVATE', 'releaseId': config['releaseId'],
        'humanDecisions': previous.get('humanDecisions', []),
        'source': {'head': head, 'base': config['baseSHA'], 'worktreeClean': not dirty, 'observedUTC': now()},
        'application': app, 'target': TARGETS[app], 'riskRouting': classify(paths),
        'localStages': {}, 'requiredCI': 'NOT_COLLECTED',
        'postRelease': {'status': 'NOT_COLLECTED'},
        'integrationAuthorized': False, 'releaseAuthorized': False,
        'productionExecutionAuthorized': False,
        'mandatoryDecisions': [
            'Existing proposal adoption: reviewed policy version/effective date and accepted role coverage',
            'Eligible current-head technical/risk review under actual repository protections',
        ],
    }
    if app == 'portal':
        record['mandatoryDecisions'].append(
            'Confirm portal canonical source/reviewed VPS release path; no new destination is inferred')
    for stage in ['validate', 'build']:
        if getattr(options, stage, False):
            record['localStages'][stage] = execute_stage(app, root, stage)
            if record['localStages'][stage]['status'] != 'PASS':
                break
    if getattr(options, 'github', False):
        if app != 'lilly' or config.get('repository') != 'EminatMKT/eminat-app':
            raise ValueError('GitHub adapter is pinned to LILLY; portal repository unverified')
        gh = evidence.github_evidence(config['repository'], config['pullRequest'], root)
        gh['matchesLocalSource'] = not dirty and gh['head'] == head and gh['base'] == config['baseSHA']
        record['github'] = gh
        record['requiredCI'] = gh['requiredCI'] if gh['matchesLocalSource'] else 'BLOCKED'
    if getattr(options, 'post_release', False):
        record['postRelease'] = production_probe(app)
        if app == 'lilly':
            sha = config.get('expectedDeployedSHA', '')
            record['deployment'] = deployment_status('EminatMKT/eminat-app', sha, root)
    return record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo-dir', required=True, type=Path)
    parser.add_argument('--config', required=True, type=Path)
    parser.add_argument('--record', required=True, type=Path)
    for flag in ['validate', 'build', 'github', 'post-release']:
        parser.add_argument('--' + flag, action='store_true')
    args = parser.parse_args()
    root = args.repo_dir.resolve()
    if any(p.resolve().is_relative_to(root) for p in [args.config, args.record]):
        parser.error('Keep configuration and the canonical private record outside the checkout')
    config = json.loads(args.config.read_text())
    previous = json.loads(args.record.read_text()) if args.record.exists() else {}
    try:
        record = safe_record(root, config, previous, args)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired, KeyError):
        # Preserve prior evidence, but do not leave an old PASS looking fresh.
        record = {'classification': 'PRIVATE', 'status': 'BLOCKED',
                  'humanDecisions': previous.get('humanDecisions', []),
                  'reason': 'COLLECTION_UNAVAILABLE_OR_INPUT_INVALID', 'observedUTC': now(),
                  'integrationAuthorized': False, 'releaseAuthorized': False,
                  'productionExecutionAuthorized': False}
    evidence.private_write(args.record, record)
    print('Private delivery record updated; no approval, merge or Production operation granted.')
    failures = record.get('status') == 'BLOCKED' or any(
        v['status'] != 'PASS' for v in record.get('localStages', {}).values())
    failures = failures or (args.github and record.get('requiredCI') != 'PASS')
    failures = failures or (args.post_release and record.get('postRelease', {}).get('status') != 'PASS')
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())

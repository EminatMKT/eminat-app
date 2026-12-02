from pathlib import Path
import hashlib,os,re,sys

root=Path(__file__).resolve().parent
try:
    for line in (root/'SHA256SUMS').read_text().splitlines():
        digest,name=line.split('  ',1)
        if not re.fullmatch('[a-f0-9]{64}',digest) or '/' in name or name in ['.','..','SHA256SUMS']:raise ValueError()
        file=root/name
        if file.is_symlink() or hashlib.sha256(file.read_bytes()).hexdigest()!=digest:raise ValueError()
    if os.environ.get('GITHUB_ACTIONS')=='true':
        workflow=root.parent.parent/'.github/workflows/production-logical-backup.yml'
        if workflow.read_bytes()!=(root/'workflow.proposed.yml').read_bytes():raise ValueError()
    print('BACKUP_PROPOSAL_PACKAGE_INTEGRITY_PASS')
except Exception:
    print('BACKUP_PROPOSAL_PACKAGE_INTEGRITY_FAILED',file=sys.stderr);sys.exit(1)

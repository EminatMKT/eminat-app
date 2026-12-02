"""Remove only the identified disposable copy; retain encrypted source archives."""
from pathlib import Path
import datetime,json,os,re,subprocess,sys
from common import *
from restore_verify import workspace,private_file,guard_container,CONFIG,WORK

IMAGE_FILE=Path('/srv/lilly-production-backup-verification/volume.img')
KEYDIR=Path('/run/lilly-backup-verify-keys')

def command(args):
    p=subprocess.run(args,capture_output=True,timeout=90)
    require(p.returncode==0,'CLEANUP_STEP_FAILED');return p.stdout

def main():
    require(sys.argv[1:] in [[],['--failed']],'CLEANUP_ARGUMENT_INVALID');failed=sys.argv[1:]==['--failed']
    workspace();private_file(CONFIG);cfg=json.loads(CONFIG.read_text());cid=guard_container(cfg,False)
    require(bool(ID_RE.fullmatch(cfg['backupId'])),'BACKUP_ID_INVALID')
    result={'backupId':cfg['backupId'],'restoreFailedOrUnverified':True}
    if not failed:
        p=WORK/'verification-result.json';private_file(p);result=json.loads(p.read_text())
        require(result['backupId']==cfg['backupId'] and result.get('rollbackProbePassed') is True and result.get('roleAttributesAndMembershipsMatch') is True,'SUCCESSFUL_VERIFICATION_REQUIRED')
    mount=json.loads(command(['findmnt','-J','--target',str(KEYDIR),'-o','TARGET,FSTYPE,OPTIONS']))['filesystems']
    require(len(mount)==1 and mount[0]['target']==str(KEYDIR) and mount[0]['fstype']=='tmpfs' and 'noswap' in mount[0]['options'].split(','),'NON_SWAPPABLE_KEY_MOUNT_REQUIRED')
    private_file(KEYDIR/'disk.key');private_file(IMAGE_FILE)
    loops=json.loads(command(['losetup','--json','--output','NAME,BACK-FILE']))['loopdevices']
    matches=[x for x in loops if x['back-file']==str(IMAGE_FILE)]
    require(len(matches)==1 and bool(re.fullmatch('/dev/loop[0-9]+',matches[0]['name'])),'VERIFICATION_LOOP_DEVICE_MISMATCH')
    loop=matches[0]['name'];status=command(['cryptsetup','status','lilly-bak-verify']).decode()
    require(bool(re.search(r'^\s*device:\s*'+re.escape(loop)+r'\s*$',status,re.M)),'VERIFICATION_MAPPER_MISMATCH')
    evidence=Path('/srv/lilly-production-backups/verification-receipts');evidence.mkdir(mode=0o700,exist_ok=True)
    require(evidence.resolve()==evidence and evidence.stat().st_uid==0 and evidence.stat().st_mode&0o777==0o700,'PRIVATE_RECEIPT_DIRECTORY_REQUIRED')
    destination=evidence/(cfg['backupId']+'.verification.json');require(not destination.exists(),'PRESERVE_EXISTING_VERIFICATION_RECEIPT')
    # Source archive and recipient key are never touched by cleanup.
    command(['docker','stop',cid]);command(['docker','rm',cid])
    command(['umount',str(WORK)]);command(['cryptsetup','close','lilly-bak-verify']);command(['losetup','--detach',loop])
    (KEYDIR/'disk.key').unlink();command(['umount',str(KEYDIR)]);KEYDIR.rmdir()
    IMAGE_FILE.unlink()
    result.update({'cleanupVerified':True,'temporaryDataCryptoErased':True,'cleanupUTC':datetime.datetime.now(datetime.timezone.utc).isoformat(),'encryptedSourceArchivePreserved':True,'productionModified':False})
    fd=os.open(destination,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w') as f:json.dump(result,f,indent=2);f.write('\n')
    print(json.dumps(result))

if __name__=='__main__':
    try:main()
    except BaseException as exc:print(json.dumps({'error':safe_code(exc),'cleanupVerified':False}),file=sys.stderr);sys.exit(1)

"""Forced-command ciphertext receiver and seven-day sweeper. No shell execution."""
from pathlib import Path
import fcntl,functools,datetime,hashlib,json,os,pwd,re,shutil,stat,sys,tarfile,tempfile
from common import *

# Preserve 12 GiB for verification, 8 GiB for host services and 1 GiB growth margin.
# This may reject a bundle on this VPS; never consume the restore reserve.
DISK_RESERVE=21*1024**3
STORE_QUOTA=2*1024**3
BACKUP_ADMISSION_MIN=23*1024**3

def sync_directory(path):
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)

def store_locked(operation):
    @functools.wraps(operation)
    def locked(base_or_stream,*args,**kwargs):
        base=base_or_stream if operation.__name__=='prune' else args[0]
        fd=os.open(base,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try:
            try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise Stop('BACKUP_STORE_BUSY') from None
            return operation(base_or_stream,*args,**kwargs)
        finally:os.close(fd)
    return locked

CONFIG=Path('/etc/lilly-production-backup/receiver.json')

def load_config():
    require(CONFIG.is_file() and not CONFIG.is_symlink(),'RECEIVER_CONFIG_REQUIRED')
    st=CONFIG.stat();require(st.st_uid==0 and not (stat.S_IMODE(st.st_mode)&0o022),'RECEIVER_CONFIG_UNSAFE')
    config=json.loads(CONFIG.read_text());base=Path(config['destination'])
    require(base==Path('/srv/lilly-production-backups/incoming') and base.resolve()==base and base.is_dir(),'RECEIVER_DESTINATION_INVALID')
    st=base.stat();require(st.st_uid==pwd.getpwnam('lilly-backup-receiver').pw_uid and stat.S_IMODE(st.st_mode)==0o700,'RECEIVER_DESTINATION_UNSAFE')
    require(bool(re.fullmatch('[a-f0-9]{64}',config.get('recipientCertificateSha256',''))),'RECEIVER_RECIPIENT_REQUIRED')
    return config,base

def validate_receipt(receipt,backup_id,files,recipient,now=None):
    now=now or datetime.datetime.now(datetime.timezone.utc)
    require(receipt.get('formatVersion')==1 and receipt.get('backupId')==backup_id and receipt.get('productionRef')==PROD_REF,'RECEIPT_IDENTITY_INVALID')
    require(receipt.get('recipientCertificateSha256')==recipient,'RECEIPT_RECIPIENT_INVALID')
    require(bool(re.fullmatch('[a-f0-9]{40}',receipt.get('sourceCommit',''))),'RECEIPT_COMMIT_INVALID')
    created=datetime.datetime.fromisoformat(receipt['createdUTC']);expires=datetime.datetime.fromisoformat(receipt['expiresUTC'])
    require(created.utcoffset()==datetime.timedelta(0) and expires-created==datetime.timedelta(days=7),'RECEIPT_RETENTION_INVALID')
    require(-300<=(now-created).total_seconds()<=3600,'RECEIPT_AGE_INVALID')
    expected='lilly-'+created.strftime('%Y%m%dT%H%M%SZ')+'-'+str(receipt['runId'])+'-'+str(receipt['runAttempt'])
    require(expected==backup_id,'RECEIPT_RUN_ID_INVALID')
    names={backup_id+'.dump.p7m',backup_id+'.manifest.json.p7m'}
    require(set(receipt.get('files',{}))==names and set(files)==names,'RECEIPT_FILESET_INVALID')
    for name in names:
        item=receipt['files'][name]
        require(set(item)=={'bytes','sha256'} and files[name]==item,'RECEIPT_HASH_MISMATCH')

@store_locked
def receive(stream,base,backup_id,recipient,max_bytes=MAX_BYTES+64*1024**2):
    require(bool(ID_RE.fullmatch(backup_id)),'BACKUP_ID_INVALID')
    require(not (base/backup_id).exists(),'BACKUP_ALREADY_EXISTS')
    require(shutil.disk_usage(base).free>=BACKUP_ADMISSION_MIN,'BACKUP_LIFECYCLE_ADMISSION_REQUIRED')
    store_bytes=sum(f.stat().st_size for d in base.iterdir() if d.is_dir() and not d.is_symlink() for f in d.iterdir() if f.is_file() and not f.is_symlink())
    require(store_bytes<STORE_QUOTA,'BACKUP_STORE_QUOTA_REACHED')
    expected={backup_id+'.dump.p7m',backup_id+'.manifest.json.p7m',backup_id+'.receipt.json'}
    temp=Path(tempfile.mkdtemp(prefix='.partial-'+backup_id+'-',dir=base));os.chmod(temp,0o700)
    files={};seen=set();total=0
    try:
        with tarfile.open(fileobj=stream,mode='r|') as archive:
            for item in archive:
                require(item.name in expected and item.name not in seen and item.isfile() and not item.sparse,'TRANSFER_MEMBER_INVALID')
                require(0<item.size<=max_bytes,'TRANSFER_SIZE_INVALID');seen.add(item.name);total+=item.size
                require(total<=max_bytes and store_bytes+total<=STORE_QUOTA,'TRANSFER_QUOTA_EXCEEDED')
                require(shutil.disk_usage(base).free>=item.size+DISK_RESERVE,'RECEIVER_FREE_SPACE_REQUIRED')
                if item.name.endswith('receipt.json'):require(item.size<=32768,'RECEIPT_SIZE_INVALID')
                if item.name.endswith('manifest.json.p7m'):require(item.size<=64*1024**2,'MANIFEST_SIZE_INVALID')
                source=archive.extractfile(item);h=hashlib.sha256();copied=0
                fd=os.open(temp/item.name,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
                with os.fdopen(fd,'wb') as target:
                    for block in iter(lambda:source.read(1024*1024),b''):
                        copied+=len(block);h.update(block);target.write(block)
                    target.flush();os.fsync(target.fileno())
                require(copied==item.size,'TRANSFER_TRUNCATED')
                if item.name.endswith('.p7m'):
                    with (temp/item.name).open('rb') as f:require(f.read(1)==b'\x30','CMS_ENVELOPE_REQUIRED')
                    files[item.name]={'bytes':copied,'sha256':h.hexdigest()}
        require(seen==expected,'TRANSFER_INCOMPLETE')
        receipt=json.loads((temp/(backup_id+'.receipt.json')).read_text());validate_receipt(receipt,backup_id,files,recipient)
        # A single receiver process may publish at once; mkdir refuses a same-ID race.
        destination=base/backup_id;destination.mkdir(mode=0o700)
        try:
            for name in sorted(expected):os.replace(temp/name,destination/name)
            # Persist all transferred directory entries before the completion marker.
            sync_directory(destination)
            fd=os.open(destination/'COMPLETE',os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
            with os.fdopen(fd,'w') as marker:
                marker.write('ciphertext-hashes-verified\n');marker.flush();os.fsync(marker.fileno())
            sync_directory(destination)
            sync_directory(base)
        except Exception:
            # This directory belongs solely to this attempted new backup; no prior backup.
            shutil.rmtree(destination);raise
        return {'backupId':backup_id,'ciphertextVerified':True}
    finally:
        shutil.rmtree(temp,ignore_errors=True)
        sync_directory(base)

@store_locked
def prune(base,now=None):
    now=now or datetime.datetime.now(datetime.timezone.utc);removed=0
    for d in base.iterdir():
        if d.is_symlink() or not d.is_dir():continue
        if d.name.startswith('.partial-'):
            if now.timestamp()-d.stat().st_mtime>86400:shutil.rmtree(d)
            continue
        if not ID_RE.fullmatch(d.name) or not (d/'COMPLETE').is_file():continue
        expected={d.name+'.dump.p7m',d.name+'.manifest.json.p7m',d.name+'.receipt.json','COMPLETE'}
        require({x.name for x in d.iterdir()}==expected and all(not x.is_symlink() and x.is_file() for x in d.iterdir()),'RETENTION_FILESET_INVALID')
        receipt=json.loads((d/(d.name+'.receipt.json')).read_text())
        created=datetime.datetime.fromisoformat(receipt['createdUTC']);expires=datetime.datetime.fromisoformat(receipt['expiresUTC'])
        require(receipt['backupId']==d.name and receipt['productionRef']==PROD_REF and expires-created==datetime.timedelta(days=7),'RETENTION_RECEIPT_INVALID')
        require(expires.tzinfo is not None,'RETENTION_TIMEZONE_REQUIRED')
        if now>=expires:shutil.rmtree(d);removed+=1
    return removed

def main():
    config,base=load_config()
    if sys.argv[1:]==['prune']:
        require(os.getuid()==0,'RETENTION_OPERATOR_REQUIRED');print(json.dumps({'expiredEncryptedBundlesRemoved':prune(base)}));return
    require(len(sys.argv)==1,'RECEIVER_ARGUMENTS_INVALID')
    command=os.environ.get('SSH_ORIGINAL_COMMAND','')
    if command=='status':
        require(shutil.disk_usage(base).free>=BACKUP_ADMISSION_MIN,'BACKUP_LIFECYCLE_ADMISSION_REQUIRED')
        print(json.dumps({'receiverReady':True,'recipientCertificateSha256':config['recipientCertificateSha256'],'retentionDays':7}));return
    match=re.fullmatch(r'receive (lilly-[0-9]{8}T[0-9]{6}Z-[0-9]+-[0-9]+)',command)
    require(match is not None,'RECEIVER_COMMAND_DENIED')
    print(json.dumps(receive(sys.stdin.buffer,base,match[1],config['recipientCertificateSha256'])))

if __name__=='__main__':
    try:main()
    except BaseException as exc:print(json.dumps({'error':safe_code(exc)}),file=sys.stderr);sys.exit(1)

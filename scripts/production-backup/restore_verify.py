"""Operator-only proposal. Every write targets a new offline verification container."""
from pathlib import Path
import datetime,json,os,re,stat,subprocess,sys,tempfile
from common import *

HERE=Path(__file__).resolve().parent
WORK=Path('/srv/lilly-production-backup-verification/work')
CONFIG=Path('/etc/lilly-production-backup/restore.json')
DB='lilly_backup_verify'

def private_file(p):
    require(p.is_file() and not p.is_symlink() and p.stat().st_uid==0 and stat.S_IMODE(p.stat().st_mode)==0o600,'PRIVATE_ROOT_FILE_REQUIRED')

def workspace():
    require(os.geteuid()==0,'ROOT_BACKUP_OPERATOR_REQUIRED')
    require(WORK.is_dir() and WORK.resolve()==WORK and stat.S_IMODE(WORK.stat().st_mode)==0o700,'PRIVATE_WORKSPACE_REQUIRED')
    p=subprocess.run(['findmnt','-J','--target',str(WORK),'-o','SOURCE,TARGET,FSTYPE'],capture_output=True,text=True)
    require(p.returncode==0,'ENCRYPTED_WORKSPACE_REQUIRED')
    mounts=json.loads(p.stdout)['filesystems']
    require(len(mounts)==1 and mounts[0]['source']=='/dev/mapper/lilly-bak-verify' and mounts[0]['target']==str(WORK),'DEDICATED_ENCRYPTED_MOUNT_REQUIRED')
    return WORK

def load():
    workspace();private_file(CONFIG);cfg=json.loads(CONFIG.read_text());bid=cfg.get('backupId','')
    require(bool(ID_RE.fullmatch(bid)),'BACKUP_ID_INVALID')
    archive=Path('/srv/lilly-production-backups/incoming')/bid
    require(archive.is_dir() and not archive.is_symlink() and (archive/'COMPLETE').is_file(),'COMPLETE_ARCHIVE_REQUIRED')
    receipt=json.loads((archive/(bid+'.receipt.json')).read_text())
    require(receipt.get('backupId')==bid and receipt.get('productionRef')==PROD_REF,'RECEIPT_IDENTITY_INVALID')
    require(datetime.datetime.fromisoformat(receipt['expiresUTC'])>datetime.datetime.now(datetime.timezone.utc),'BACKUP_RETENTION_EXPIRED')
    for suffix in ['dump.p7m','manifest.json.p7m']:
        p=archive/(bid+'.'+suffix);item=receipt['files'][p.name]
        require(p.is_file() and not p.is_symlink() and p.stat().st_size==item['bytes'] and sha(p)==item['sha256'],'CIPHERTEXT_INTEGRITY_FAILED')
    return cfg,archive,receipt

def guard_container(cfg,running_required=True):
    cid=cfg.get('containerId','');require(bool(re.fullmatch('[a-f0-9]{64}',cid)),'VERIFIER_CONTAINER_ID_REQUIRED')
    p=subprocess.run(['docker','inspect',cid],capture_output=True)
    require(p.returncode==0,'VERIFIER_CONTAINER_MISSING');c=json.loads(p.stdout)[0]
    h=c['HostConfig'];labels=c['Config'].get('Labels') or {}
    require(c['Id']==cid and c['Config']['Image']==IMAGE and (c['State']['Running'] or not running_required),'VERIFIER_IMAGE_OR_STATE_INVALID')
    require(labels.get('purpose')=='lilly-production-backup-verification-only' and c['Name'].startswith('/lilly-backup-verify-'),'VERIFIER_PURPOSE_INVALID')
    require(h['NetworkMode']=='none' and not h.get('PortBindings') and not h.get('Privileged') and 0<h['Memory']<=1024**3 and h['MemorySwap']==h['Memory'],'VERIFIER_ISOLATION_INVALID')
    require(not any(v for v in c['NetworkSettings']['Ports'].values()),'VERIFIER_PORT_EXPOSED')
    binds=[m for m in c['Mounts'] if m['Type']=='bind']
    require(len(binds)==1 and binds[0]['Destination']=='/var/lib/postgresql/data' and Path(binds[0]['Source']).resolve()==WORK/'pgdata','VERIFIER_MOUNTS_INVALID')
    return cid

def sql(cid,q,db=DB,raw=False):
    p=subprocess.run(['docker','exec','-i',cid,'psql','-X','-q','-A','-t','-U','supabase_admin','-d',db,'-v','ON_ERROR_STOP=1'],input=q.encode(),capture_output=True,timeout=150)
    require(p.returncode==0,'ISOLATED_SQL_FAILED')
    return p.stdout.decode().strip() if raw else json.loads(p.stdout)

def tool(args,archive,selection=None):
    extra=[] if selection is None else ['--mount',f'type=bind,src={selection},dst=/run/public.list,readonly']
    p=subprocess.run(['docker','run','--rm','--user','0:0','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges:true','--memory','512m','--memory-swap','512m','--pids-limit','64','--log-driver','none','--mount',f'type=bind,src={archive},dst=/run/input.dump,readonly']+extra+['--entrypoint','pg_restore',IMAGE]+args+['/run/input.dump'],stdout=subprocess.PIPE if '--list' in args or '--file=-' in args else subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=300)
    require(p.returncode==0,'ARCHIVE_STRUCTURE_INVALID')
    return p.stdout

def archive_creates_public(archive,workdir=WORK):
    toc=tool(['--list'],archive).decode()
    entries=[line for line in toc.splitlines() if re.search(r'^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\s',line)]
    if not entries:return False
    require(len(entries)==1,'PUBLIC_SCHEMA_TOC_AMBIGUOUS')
    # A public-schema TOC entry can contain only ALTER/COMMENT, rather than CREATE.
    # Render just that entry, never arbitrary function bodies or table data.
    with tempfile.NamedTemporaryFile(mode='w',prefix='public-schema-',suffix='.list',dir=workdir) as selected:
        selected.write(entries[0]+'\n');selected.flush()
        ddl=tool(['--schema-only','--file=-','--use-list=/run/public.list'],archive,Path(selected.name)).decode()
    require(len(ddl)<=1024**2,'PUBLIC_SCHEMA_DEFINITION_LIMIT')
    return bool(re.search(r'^CREATE SCHEMA (?:public|"public");\s*$',ddl,re.M))

def prepare(cfg,archive,receipt):
    key=Path('/etc/lilly-production-backup/recipient.key.pem');private_file(key)
    cert=Path('/etc/lilly-production-backup/recipient.cert.pem');recipient=validate_certificate(cert)
    require(recipient==receipt['recipientCertificateSha256'],'ARCHIVE_RECIPIENT_MISMATCH')
    bid=cfg['backupId'];outputs=[]
    try:
        for suffix,target in [('manifest.json.p7m','manifest.json'),('dump.p7m','database.dump')]:
            destination=WORK/target;require(not destination.exists(),'PRESERVE_EXISTING_DECRYPTED_COPY')
            with destination.open('xb') as f:
                destination.chmod(0o600);outputs.append(destination)
                p=subprocess.run(['openssl','cms','-decrypt','-binary','-inform','DER','-in',str(archive/(bid+'.'+suffix)),'-inkey',str(key)],stdout=f,stderr=subprocess.DEVNULL,timeout=300)
            require(p.returncode==0,'CMS_AUTHENTICATION_OR_DECRYPTION_FAILED')
        manifest=json.loads((WORK/'manifest.json').read_text())
        require(manifest['backupId']==bid and manifest['productionRef']==PROD_REF and manifest['sourceCommit']==receipt['sourceCommit'] and manifest['recipientCertificateSha256']==recipient,'PRIVATE_MANIFEST_MISMATCH')
        dump=WORK/'database.dump';require(dump.stat().st_size==manifest['dumpPlaintext']['bytes'] and sha(dump)==manifest['dumpPlaintext']['sha256'],'PLAINTEXT_ARCHIVE_HASH_FAILED')
        with dump.open('rb') as f:require(f.read(5)==b'PGDMP','POSTGRES_CUSTOM_ARCHIVE_REQUIRED')
        require(manifest['source']['version']//10000==17 and manifest['snapshotShared'] is True,'SOURCE_SNAPSHOT_OR_VERSION_INVALID')
        # List, then fully decompress/render all archive entries to /dev/null before restoring.
        tool(['--list'],dump);tool(['--file=/dev/null','--exit-on-error'],dump)
    except BaseException:
        for f in outputs:f.unlink(missing_ok=True)
        raise
    print(json.dumps({'backupId':bid,'authenticatedDecryption':True,'sourceDumpHashMatched':True,'archiveStructureChecked':True,'restorePassed':False}))

def restore(cfg):
    cid=guard_container(cfg);manifest=json.loads((WORK/'manifest.json').read_text());private_file(WORK/'database.dump')
    require(sha(WORK/'database.dump')==manifest['dumpPlaintext']['sha256'],'PLAINTEXT_ARCHIVE_HASH_FAILED')
    require(sql(cid,"SELECT to_json(EXISTS(SELECT 1 FROM pg_database WHERE datname='"+DB+"'))",db='postgres') is False,'PRESERVE_EXISTING_VERIFICATION_DATABASE')
    # Match extension names and versions before touching the disposable target database.
    available=sql(cid,"SELECT json_agg(json_build_object('name',name,'version',version)) FROM pg_available_extension_versions",db='postgres')
    for ext in manifest['roleAndDatabaseMetadata']['extensions']:
        require(any(a['name']==ext['name'] and a['version']==ext['version'] for a in available),'EXACT_EXTENSION_VERSION_REQUIRED')
    state=sql(cid,"SELECT json_build_object('cron_jobs_off',current_setting('cron.launch_active_jobs',true),'cron_database',current_setting('cron.database_name',true))",db='postgres')
    require(state['cron_jobs_off']=='off' and state['cron_database']==DB,'VERIFIER_SCHEDULER_CONFIGURATION_REQUIRED')
    roles=set(sql(cid,'SELECT json_agg(rolname) FROM pg_roles',db='postgres'))
    for role in manifest['roleAndDatabaseMetadata']['roles']:
        if role['name'] in roles:continue
        require(not role['name'].startswith('pg_'),'BUILTIN_ROLE_MISMATCH')
        flags=['NOLOGIN']
        for k,positive,negative in [('superuser','SUPERUSER','NOSUPERUSER'),('inherit','INHERIT','NOINHERIT'),('create_role','CREATEROLE','NOCREATEROLE'),('create_db','CREATEDB','NOCREATEDB'),('replication','REPLICATION','NOREPLICATION'),('bypass_rls','BYPASSRLS','NOBYPASSRLS')]:flags.append(positive if role[k] else negative)
        sql(cid,'CREATE ROLE '+ident(role['name'])+' '+' '.join(flags),db='postgres',raw=True)
    # Locale/encoding must match the manifest; no guessed production passwords or keys.
    d=manifest['roleAndDatabaseMetadata']['database']
    require(d['locale_provider']=='c','LOCALE_PROVIDER_REQUIRES_REVIEW')
    sql(cid,'CREATE DATABASE '+ident(DB)+' OWNER '+ident(d['owner'])+' TEMPLATE template0 ENCODING '+literal(d['encoding'])+' LC_COLLATE '+literal(d['collate'])+' LC_CTYPE '+literal(d['ctype']),db='postgres',raw=True)
    # Some pg_dump versions assume the template's public schema; other archives
    # explicitly create it. Preserve the former and remove only the latter's stub.
    if archive_creates_public(WORK/'database.dump'):sql(cid,'DROP SCHEMA public',raw=True)
    # Stream from the encrypted work volume into this exact network-disabled container.
    with (WORK/'database.dump').open('rb') as f:
        p=subprocess.run(['docker','exec','-i',cid,'pg_restore','-U','supabase_admin','--dbname='+DB,'--exit-on-error','--single-transaction','--no-tablespaces'],stdin=f,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=900)
    require(p.returncode==0,'ISOLATED_RESTORE_FAILED_NO_ACCEPTANCE')
    print(json.dumps({'backupId':cfg['backupId'],'restoreCommandCompleted':True,'integrityVerificationRequired':True}))

def data_hashes(cid,manifest):
    results={}
    for label in sorted(manifest['tableData']):
        matches=[t for t in manifest['catalog']['tables'] if t['schema']+'.'+t['name']==label]
        require(len(matches)==1,'TABLE_MANIFEST_AMBIGUOUS');t=matches[0]
        q="BEGIN READ ONLY; SET LOCAL search_path='pg_catalog'; SET LOCAL timezone='UTC'; SET LOCAL DateStyle='ISO'; SET LOCAL bytea_output='hex'; SET LOCAL extra_float_digits=3; SET LOCAL statement_timeout='120s'; "+table_hash_query(t)+'; ROLLBACK;'
        with tempfile.TemporaryFile(dir=WORK) as err:
            p=subprocess.Popen(['docker','exec','-i',cid,'psql','-X','-q','-A','-t','-U','supabase_admin','-d',DB,'-v','ON_ERROR_STOP=1'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=err)
            try:
                p.stdin.write(q.encode());p.stdin.close();results[label]=digest_stream(p.stdout);require(p.wait(timeout=150)==0,'RESTORED_TABLE_HASH_FAILED')
            finally:
                if p.poll() is None:p.kill();p.wait()
    return results

def reconcile_missing_grants(cfg):
    """Known pg_dump namespace/identity-sequence ACL omissions, offline target only."""
    cid=guard_container(cfg);manifest=json.loads((WORK/'manifest.json').read_text())
    source=manifest['catalog'];actual=sql(cid,(HERE/'catalog.sql').read_text());count=0
    for statement in missing_grant_sql(source,actual):sql(cid,statement,raw=True);count+=1
    print(json.dumps({'backupId':cfg['backupId'],'sourceManifestGrantsRestored':count,'scope':'isolated verification copy only','verificationStillRequired':True}))

def verify(cfg):
    cid=guard_container(cfg);manifest=json.loads((WORK/'manifest.json').read_text())
    require(manifest['productionRef']==PROD_REF and manifest['backupId']==cfg['backupId'],'PRIVATE_MANIFEST_MISMATCH')
    actual=sql(cid,(HERE/'catalog.sql').read_text())
    require(normalize_catalog(actual)==normalize_catalog(manifest['catalog']),'CATALOG_OR_PERMISSION_DRIFT')
    require(data_hashes(cid,manifest)==manifest['tableData'],'RESTORED_TABLE_DATA_MISMATCH')
    before={(s['schemaname'],s['sequencename']):s for s in manifest['catalog']['sequences'] or []}
    after={(s['schemaname'],s['sequencename']):s for s in manifest['sequenceCaptureAfterDump'] or []}
    for s in actual['sequences'] or []:
        k=(s['schemaname'],s['sequencename']);lo=before[k]['last_value'];hi=after[k]['last_value'];value=s['last_value']
        require(not s['cycle'],'CYCLING_SEQUENCE_REQUIRES_REVIEW')
        require((lo is None and hi is None and value is None) or (lo is not None and hi is not None and value is not None and min(lo,hi)<=value<=max(lo,hi)),'SEQUENCE_CAPTURE_WINDOW_MISMATCH')
    # No production login/password is copied. Other role attributes/defaults must match.
    roles=sql(cid,"SELECT json_agg(json_build_object('name',rolname,'superuser',rolsuper,'inherit',rolinherit,'create_role',rolcreaterole,'create_db',rolcreatedb,'replication',rolreplication,'bypass_rls',rolbypassrls,'config',rolconfig) ORDER BY rolname) FROM pg_roles")
    by_name={r['name']:r for r in roles}
    for expected in manifest['roleAndDatabaseMetadata']['roles']:
        expected={k:v for k,v in expected.items() if k!='can_login'}
        require(by_name.get(expected['name'])==expected,'ROLE_ATTRIBUTES_OR_DEFAULTS_REQUIRE_ISOLATED_REVIEW')
    members=sql(cid,"SELECT json_agg(json_build_object('role',pg_get_userbyid(roleid),'member',pg_get_userbyid(member),'grantor',pg_get_userbyid(grantor),'admin',admin_option,'inherit',inherit_option,'set',set_option)) FROM pg_auth_members")
    canonical=lambda rows:sorted(json.dumps(r,sort_keys=True) for r in (rows or []))
    require(canonical(members)==canonical(manifest['roleAndDatabaseMetadata']['memberships']),'ROLE_MEMBERSHIP_DRIFT_REQUIRES_ISOLATED_REVIEW')
    # A transaction rollback changes neither schema nor restored rows. No app RPC runs.
    sql(cid,'BEGIN; CREATE TABLE public.lilly_backup_rollback_probe(id integer); ROLLBACK;',raw=True)
    require(normalize_catalog(sql(cid,(HERE/'catalog.sql').read_text()))==normalize_catalog(actual),'ROLLBACK_SCHEMA_DRIFT')
    require(data_hashes(cid,manifest)==manifest['tableData'],'ROLLBACK_DATA_DRIFT')
    result={'backupId':cfg['backupId'],'verifiedUTC':datetime.datetime.now(datetime.timezone.utc).isoformat(),'productionRef':PROD_REF,'sourceCommit':manifest['sourceCommit'],'userSchemaTableCount':sum(t['relkind'] in ['r','p'] for t in manifest['catalog']['tables']),'migrationRecords':manifest['tableData'].get('supabase_migrations.schema_migrations',{}).get('rows'),'schemaPoliciesGrantsAndIndexesMatch':True,'ordinaryAndExtensionConfigurationTableHashesMatch':True,'roleAttributesAndMembershipsMatch':True,'sequenceCaptureWindowVerified':True,'rollbackProbePassed':True,'postgresRolePasswordsCopied':False,'sourceDatabaseModified':False,'externalServicesConnected':False,'cleanupVerified':False,'productionReleaseAuthorizedByThisTool':False}
    p=WORK/'verification-result.json';p.write_text(json.dumps(result,indent=2)+'\n');p.chmod(0o600);print(json.dumps(result))

if __name__=='__main__':
    try:
        require(sys.argv[1:] in [['prepare'],['restore'],['reconcile'],['verify']],'MODE_INVALID')
        cfg,archive,receipt=load()
        {'prepare':lambda:prepare(cfg,archive,receipt),'restore':lambda:restore(cfg),'reconcile':lambda:reconcile_missing_grants(cfg),'verify':lambda:verify(cfg)}[sys.argv[1]]()
    except BaseException as exc:
        print(json.dumps({'error':safe_code(exc),'restoreAcceptancePassed':False}),file=sys.stderr);sys.exit(1)

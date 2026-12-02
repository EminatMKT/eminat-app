"""PROPOSAL: run only inside the maintainer-installed protected GitHub workflow."""
from pathlib import Path
import datetime,hashlib,json,os,re,shutil,subprocess,sys,tarfile,tempfile,time
from common import *

HERE=Path(__file__).resolve().parent
CA_SHA='700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7'

class Client:
    def __init__(self,folder):
        host,user,password=connection_parts(os.environ.pop('LILLY_BACKUP_DB_URL',''))
        pgpass=folder/'pgpass';pgpass.write_text(host+':5432:postgres:'+user+':'+password.replace('\\','\\\\').replace(':','\\:')+'\n');pgpass.chmod(0o600);del password
        require(sha(HERE/'supabase-ca.crt')==CA_SHA,'CA_INTEGRITY_FAILED')
        self.base=['docker','run','--rm','--user',f'{os.getuid()}:{os.getgid()}','--network','host','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges:true','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','64','--log-driver','none','--mount',f'type=bind,src={pgpass},dst=/run/secrets/pgpass,readonly','--mount',f'type=bind,src={HERE}/supabase-ca.crt,dst=/run/config/ca.crt,readonly']
        values={'PGHOST':host,'PGPORT':'5432','PGUSER':user,'PGDATABASE':'postgres','PGPASSFILE':'/run/secrets/pgpass','PGSSLMODE':'verify-full','PGSSLROOTCERT':'/run/config/ca.crt','PGCONNECT_TIMEOUT':'10','PGAPPNAME':'lilly-protected-logical-backup','PGOPTIONS':'-c default_transaction_read_only=on -c statement_timeout=120000 -c lock_timeout=5000 -c timezone=UTC -c DateStyle=ISO -c bytea_output=hex -c extra_float_digits=3 -c search_path=pg_catalog'}
        for k,v in values.items():self.base+=['--env',k+'='+v]
        self.folder=folder;self.snapshot=None
    def cmd(self,program,args,interactive=False):return self.base+(['--interactive'] if interactive else [])+['--entrypoint',program,IMAGE]+args
    def start(self,program,args,**kw):return subprocess.Popen(self.cmd(program,args,kw.get('stdin')==subprocess.PIPE),**kw)
    def query_text(self,q,snapshot=True):
        if q.startswith('BEGIN READ ONLY;'):q=q.replace('BEGIN READ ONLY;','',1)
        # The catalog template ends ROLLBACK. Never submit a nested transaction.
        q=re.sub(r'ROLLBACK;\s*$','',q)
        begin='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'
        if snapshot and self.snapshot:begin+=' SET TRANSACTION SNAPSHOT '+literal(self.snapshot)+';'
        return begin+'\n'+q+'; ROLLBACK;\n'
    def sql(self,q,snapshot=True):
        p=subprocess.run(self.cmd('psql',['-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1'],True),input=self.query_text(q,snapshot).encode(),capture_output=True,timeout=150)
        require(p.returncode==0,'READ_ONLY_QUERY_FAILED');return json.loads(p.stdout)
    def hashes(self,tables):
        results={}
        for t in tables:
            if t['relkind'] not in ['r','p']:continue
            with tempfile.TemporaryFile(dir=self.folder) as error:
                p=self.start('psql',['-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=error)
                try:
                    p.stdin.write(self.query_text(table_hash_query(t)).encode());p.stdin.close()
                    label=t['schema']+'.'+t['name'];require(label not in results,'AMBIGUOUS_TABLE_LABEL')
                    results[label]=digest_stream(p.stdout)
                    require(p.wait(timeout=150)==0,'TABLE_HASH_FAILED')
                finally:
                    if p.poll() is None:p.kill();p.wait()
        return results

def preflight(c):
    state=c.sql("SELECT json_build_object('currentUser',current_user,'sessionUser',session_user,'role',(SELECT json_build_object('superuser',rolsuper,'createRole',rolcreaterole,'createDatabase',rolcreatedb,'replication',rolreplication,'bypassRls',rolbypassrls) FROM pg_roles WHERE rolname=current_user),'version',current_setting('server_version_num')::int,'ssl',(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),'read_only',current_setting('transaction_read_only'),'database',current_database(),'database_bytes',pg_database_size(current_database()),'recovery',pg_is_in_recovery(),'membership_tables',to_regclass('public.sales_memberships') IS NOT NULL AND to_regclass('public.sales_payments') IS NOT NULL,'migration_history',to_regclass('supabase_migrations.schema_migrations') IS NOT NULL)",False)
    require(state.get('currentUser')==SOURCE_ROLE and state.get('sessionUser')==SOURCE_ROLE,'SOURCE_EFFECTIVE_IDENTITY_INVALID')
    role=state.get('role') or {}
    require(all(role.get(k) is False for k in ('superuser','createRole','createDatabase','replication')),'SOURCE_ROLE_AUTHORITY_REQUIRES_REVIEW')
    require(state['version']//10000==17 and state['ssl'] and state['read_only']=='on' and state['database']=='postgres' and not state['recovery'],'SOURCE_VERSION_OR_READ_ONLY_INVALID')
    require(state['database_bytes']<=MAX_BYTES,'SOURCE_SIZE_REQUIRES_REVIEW')
    require(state['membership_tables'] and state['migration_history'],'MEMBERSHIP_BASELINE_OR_LEDGER_MISSING')
    missing=c.sql("""SELECT coalesce(json_agg(x),'[]'::json) FROM (
      SELECT n.nspname AS schema,c.relname AS object,
        CASE WHEN NOT has_schema_privilege(current_user,n.oid,'USAGE') THEN 'SCHEMA_USAGE'
        WHEN c.relkind='S' AND NOT has_sequence_privilege(current_user,c.oid,'SELECT') THEN 'SEQUENCE_SELECT'
        WHEN c.relkind IN ('r','p','m') AND NOT has_table_privilege(current_user,c.oid,'SELECT') THEN 'TABLE_SELECT'
        WHEN c.relrowsecurity AND ((SELECT NOT rolbypassrls AND NOT rolsuper FROM pg_roles WHERE rolname=current_user)
          AND (c.relforcerowsecurity OR NOT pg_has_role(current_user::regrole,c.relowner,'USAGE'))) THEN 'RLS_BYPASS_OR_UNFORCED_OWNER' END AS capability
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','m','S')
        AND (NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
          OR EXISTS(SELECT 1 FROM pg_extension e WHERE c.oid=ANY(e.extconfig)))
    ) x WHERE capability IS NOT NULL""",False)
    if missing:
        # Object identifiers and required privilege kinds only; never server errors or rows.
        print(json.dumps({'error':'BACKUP_PERMISSION_REQUIRED','missingCapabilities':missing}),flush=True)
        raise Stop('BACKUP_PERMISSION_REQUIRED')
    return state

def stream_encrypted(c,cert,out):
    with out.open('xb') as target,tempfile.TemporaryFile(dir=c.folder) as dump_error,tempfile.TemporaryFile(dir=c.folder) as crypto_error:
        out.chmod(0o600)
        dump=c.start('pg_dump',['--format=custom','--no-tablespaces','--lock-wait-timeout=5s','--snapshot='+c.snapshot],stdout=subprocess.PIPE,stderr=dump_error)
        enc=subprocess.Popen(encrypt_command(cert),stdin=subprocess.PIPE,stdout=target,stderr=crypto_error)
        h=hashlib.sha256();size=0
        try:
            for block in iter(lambda:dump.stdout.read(1024*1024),b''):
                size+=len(block);require(size<=MAX_BYTES,'DUMP_LIMIT_EXCEEDED');h.update(block);enc.stdin.write(block)
            enc.stdin.close()
            require(dump.wait(timeout=150)==0,'PG_DUMP_FAILED')
            require(enc.wait(timeout=150)==0,'ENCRYPTION_FAILED')
        finally:
            for p in [dump,enc]:
                if p.poll() is None:p.kill();p.wait()
    require(size>5,'EMPTY_DUMP');return {'sha256':h.hexdigest(),'bytes':size}

def encrypt_manifest(cert,out,data):
    encoded=json.dumps(data,separators=(',',':')).encode();require(len(encoded)<=60*1024**2,'MANIFEST_LIMIT_EXCEEDED')
    with out.open('xb') as target:
        out.chmod(0o600)
        p=subprocess.run(encrypt_command(cert),input=encoded,stdout=target,stderr=subprocess.PIPE,timeout=120)
    require(p.returncode==0,'MANIFEST_ENCRYPTION_FAILED')

def ssh_command(secrets_folder,command):
    # Typed forced commands only; never scp or a general remote shell.
    host=os.environ.get('LILLY_BACKUP_VPS_HOST','');require(host=='2.25.126.194','VPS_TARGET_INVALID')
    key=secrets_folder/'receiver.key'
    if not key.exists():key.write_text(os.environ.pop('LILLY_BACKUP_RECEIVER_SSH_KEY',''));key.chmod(0o600)
    known=secrets_folder/'known_hosts'
    if not known.exists():known.write_text(os.environ.get('LILLY_BACKUP_SSH_KNOWN_HOSTS',''));known.chmod(0o600)
    require(key.stat().st_size>100 and known.stat().st_size>30,'RECEIVER_AUTH_CONFIGURATION_REQUIRED')
    require(bool(re.fullmatch(r'2\.25\.126\.194 ssh-ed25519 [A-Za-z0-9+/=]{64,120}(?: [^\r\n]*)?\n?',known.read_text())),'PINNED_VPS_HOST_KEY_REQUIRED')
    return ['ssh','-T','-i',str(key),'-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+str(known),'-o','GlobalKnownHostsFile=/dev/null','-o','BatchMode=yes','-o','ConnectTimeout=15','lilly-backup-receiver@'+host,command]

def transport_preflight(secrets_folder,recipient):
    p=subprocess.run(ssh_command(secrets_folder,'status'),stdin=subprocess.DEVNULL,capture_output=True,timeout=30)
    require(p.returncode==0,'PRIVATE_RECEIVER_NOT_READY')
    response=json.loads(p.stdout)
    require(response.get('receiverReady') is True and response.get('recipientCertificateSha256')==recipient and response.get('retentionDays')==7,'PRIVATE_RECEIVER_CONFIGURATION_MISMATCH')

def transfer(folder,secrets_folder,backup_id):
    args=ssh_command(secrets_folder,'receive '+backup_id)
    p=subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        with tarfile.open(fileobj=p.stdin,mode='w|') as archive:
            for suffix in ['dump.p7m','manifest.json.p7m','receipt.json']:
                f=folder/(backup_id+'.'+suffix);info=archive.gettarinfo(str(f),arcname=f.name);info.mode=0o600;info.uid=0;info.gid=0
                with f.open('rb') as stream:archive.addfile(info,stream)
        p.stdin.close();p.stdin=None
        stdout,_=p.communicate(timeout=180)
        require(p.returncode==0,'PRIVATE_DELIVERY_FAILED')
        response=json.loads(stdout);require(response=={'backupId':backup_id,'ciphertextVerified':True},'RECEIVER_ACK_INVALID')
    finally:
        if p.poll() is None:p.kill();p.wait()

def main():
    require(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REPOSITORY')==REPOSITORY and os.environ.get('GITHUB_REF')=='refs/heads/main','PROTECTED_GITHUB_EXECUTION_REQUIRED')
    commit=os.environ.get('GITHUB_SHA','');require(bool(re.fullmatch('[a-f0-9]{40}',commit)) and commit==os.environ.get('BACKUP_EXACT_COMMIT'),'EXACT_MAIN_REQUIRED')
    run=os.environ.get('GITHUB_RUN_ID','');attempt=os.environ.get('GITHUB_RUN_ATTEMPT','');require(run.isdigit() and attempt.isdigit(),'RUN_ID_INVALID')
    require(Path('/dev/shm').is_dir(),'PRIVATE_RAM_STORAGE_REQUIRED');os.umask(0o077)
    runner_tmp=Path(os.environ.get('RUNNER_TEMP',''))
    require(runner_tmp.is_absolute() and runner_tmp.is_dir(),'RUNNER_PRIVATE_TEMP_REQUIRED')
    with tempfile.TemporaryDirectory(prefix='lilly-backup-secrets-',dir='/dev/shm') as tmp, tempfile.TemporaryDirectory(prefix='lilly-backup-cipher-',dir=runner_tmp) as cipher:
        secrets_folder=Path(tmp);folder=Path(cipher);cert=secrets_folder/'recipient.pem';cert.write_text(os.environ.get('LILLY_BACKUP_RECIPIENT_CERT_PEM',''));cert.chmod(0o600);recipient=validate_certificate(cert)
        transport_preflight(secrets_folder,recipient)
        c=Client(secrets_folder);source=preflight(c)
        require(shutil.disk_usage(folder).free>=2*source['database_bytes']+1024**3,'RUNNER_FREE_SPACE_REQUIRED')
        now=datetime.datetime.now(datetime.timezone.utc);backup_id='lilly-'+now.strftime('%Y%m%dT%H%M%SZ')+'-'+run+'-'+attempt
        exporter=None
        try:
            with tempfile.TemporaryFile(dir=secrets_folder) as errors:
                exporter=c.start('psql',['-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=errors)
                exporter.stdin.write(b'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();\n');exporter.stdin.flush()
                # Kill-bound by the workflow timeout; snapshot transaction never writes.
                c.snapshot=exporter.stdout.readline().decode().strip();require(bool(re.fullmatch('[0-9A-Fa-f-]{10,80}',c.snapshot)),'SNAPSHOT_EXPORT_FAILED')
                catalog=c.sql((HERE/'catalog.sql').read_text())
                tables=c.sql("SELECT coalesce(json_agg(json_build_object('schema',n.nspname,'name',t.relname,'relkind',t.relkind) ORDER BY n.nspname,t.relname),'[]'::json) FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE t.relkind IN ('r','p') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND (NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=t.oid AND d.deptype='e') OR EXISTS(SELECT 1 FROM pg_extension e WHERE t.oid=ANY(e.extconfig)))")
                hashes=c.hashes(tables)
                roles_query="SELECT json_build_object('roles',(SELECT json_agg(json_build_object('name',rolname,'superuser',rolsuper,'inherit',rolinherit,'create_role',rolcreaterole,'create_db',rolcreatedb,'can_login',rolcanlogin,'replication',rolreplication,'bypass_rls',rolbypassrls,'config',rolconfig) ORDER BY rolname) FROM pg_roles),'memberships',(SELECT json_agg(json_build_object('role',pg_get_userbyid(roleid),'member',pg_get_userbyid(member),'grantor',pg_get_userbyid(grantor),'admin',admin_option,'inherit',inherit_option,'set',set_option) ORDER BY roleid,member,grantor) FROM pg_auth_members),'database',(SELECT json_build_object('owner',pg_get_userbyid(datdba),'encoding',pg_encoding_to_char(encoding),'collate',datcollate,'ctype',datctype,'locale_provider',datlocprovider,'locale',to_jsonb(d)->>'datlocale','acl',datacl::text) FROM pg_database d WHERE datname=current_database()),'extensions',(SELECT json_agg(json_build_object('name',extname,'version',extversion,'schema',extnamespace::regnamespace::text) ORDER BY extname) FROM pg_extension))"
                roles=c.sql(roles_query)
                plain=stream_encrypted(c,cert,folder/(backup_id+'.dump.p7m'))
                after=c.sql((HERE/'catalog.sql').read_text(),False)
                require(normalize_catalog(catalog)==normalize_catalog(after),'CATALOG_CHANGED_DURING_BACKUP')
                require(roles==c.sql(roles_query,False),'ROLE_CONFIGURATION_CHANGED_DURING_BACKUP')
                manifest={'formatVersion':1,'backupId':backup_id,'productionRef':PROD_REF,'createdUTC':now.isoformat(),'source':source,'sourceCommit':commit,'runId':run,'runAttempt':attempt,'snapshotShared':True,'pgClientImage':IMAGE,'dumpPlaintext':plain,'catalog':catalog,'tableData':hashes,'sequenceCaptureAfterDump':after['sequences'],'roleAndDatabaseMetadata':roles,'encryption':'CMS AES-256-GCM / RSA-OAEP-SHA256','recipientCertificateSha256':recipient,'retentionDays':7,'storageObjectBytesIncluded':False,'externalEncryptionKeysIncluded':False,'dataScope':'pg_dump ordinary/partition tables and extension configuration tables; extension runtime tables, foreign data and recomputed materialized-view contents are not source row-hash claims'}
                encrypt_manifest(cert,folder/(backup_id+'.manifest.json.p7m'),manifest)
        finally:
            if exporter and exporter.poll() is None:
                try:exporter.stdin.write(b'ROLLBACK;\n');exporter.stdin.flush();exporter.stdin.close();exporter.wait(timeout=15)
                except Exception:exporter.kill();exporter.wait()
        files={}
        for suffix in ['dump.p7m','manifest.json.p7m']:
            f=folder/(backup_id+'.'+suffix);files[f.name]={'bytes':f.stat().st_size,'sha256':sha(f)}
        receipt={'formatVersion':1,'backupId':backup_id,'productionRef':PROD_REF,'createdUTC':now.isoformat(),'expiresUTC':(now+datetime.timedelta(days=7)).isoformat(),'sourceCommit':commit,'runId':run,'runAttempt':attempt,'recipientCertificateSha256':recipient,'files':files}
        (folder/(backup_id+'.receipt.json')).write_text(json.dumps(receipt,indent=2)+'\n')
        transfer(folder,secrets_folder,backup_id)
        print(json.dumps({'backupId':backup_id,'encryptedDelivery':'VERIFIED','productionRef':PROD_REF,'restoreVerified':False}),flush=True)

if __name__=='__main__':
    try:main()
    except BaseException as exc:
        print(json.dumps({'error':safe_code(exc),'backupAcceptancePassed':False}),file=sys.stderr);sys.exit(1)

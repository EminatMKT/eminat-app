"""Shared backup proposal primitives. No production operation runs on import."""
from pathlib import Path
import hashlib,json,os,re,subprocess,urllib.parse

PROD_REF='ruedelunbtaomhrzgelc'
REPOSITORY='EminatMKT/eminat-app'
IMAGE='supabase/postgres@sha256:32ca70a96e411fde7203ce84b832c69d1a97b82a979008aa317ca85fe5dcfcf3'
MAX_BYTES=512*1024**2
SOURCE_ROLE='lilly_backup_reader'
ID_RE=re.compile(r'lilly-[0-9]{8}T[0-9]{6}Z-[0-9]+-[0-9]+')

class Stop(RuntimeError):
    """Only fixed, non-secret protocol codes belong in this exception."""

def require(ok,code):
    if not ok: raise Stop(code)

def ident(value): return '"'+value.replace('"','""')+'"'
def literal(value): return "'"+value.replace("'","''")+"'"
def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    return h.hexdigest()

def connection_parts(url):
    try:
        p=urllib.parse.urlsplit(url);host=p.hostname or '';user=urllib.parse.unquote(p.username or '')
        direct=host==f'db.{PROD_REF}.supabase.co'
        pooler=bool(re.fullmatch(r'[a-z0-9-]+\.pooler\.supabase\.com',host)) and user==f'{SOURCE_ROLE}.{PROD_REF}'
        require(p.scheme in ['postgres','postgresql'] and (direct or pooler),'PRODUCTION_TARGET_INVALID')
        require((p.port or 5432)==5432 and p.path=='/postgres' and not p.query and not p.fragment,'PRODUCTION_TARGET_INVALID')
        require((user==SOURCE_ROLE if direct else pooler) and bool(p.password),'PRODUCTION_IDENTITY_INVALID')
        password=urllib.parse.unquote(p.password)
        require(not any(c in password for c in '\x00\r\n'),'CREDENTIAL_FORMAT_INVALID')
        return host,user,password
    except Stop:raise
    except Exception:raise Stop('PRODUCTION_TARGET_INVALID') from None

def encrypt_command(cert):
    return ['openssl','cms','-encrypt','-binary','-outform','DER','-stream','-aes-256-gcm',
            '-recip',str(cert),'-keyopt','rsa_padding_mode:oaep','-keyopt','rsa_oaep_md:sha256']

def validate_certificate(cert):
    try:
        version=subprocess.run(['openssl','version'],capture_output=True,check=True).stdout.decode()
        require(bool(re.match(r'OpenSSL [3-9]\.',version)),'OPENSSL_3_REQUIRED')
        p=subprocess.run(['openssl','x509','-in',str(cert),'-noout','-text','-checkend','691200'],capture_output=True)
        require(p.returncode==0,'RECIPIENT_CERTIFICATE_INVALID_OR_EXPIRING')
        text=p.stdout.decode()
        require('Public Key Algorithm: rsaEncryption' in text and bool(re.search(r'Public-Key: \((3072|4096|7680|8192) bit\)',text)),'RECIPIENT_RSA_3072_REQUIRED')
        p=subprocess.run(['openssl','x509','-in',str(cert),'-outform','DER'],capture_output=True,check=True)
        return hashlib.sha256(p.stdout).hexdigest()
    except Stop:raise
    except Exception:raise Stop('RECIPIENT_CERTIFICATE_INVALID') from None

def normalize_catalog(catalog):
    x=json.loads(json.dumps(catalog));positions={}
    for col in x.get('columns') or []:
        key=(col['schema'],col['name']);positions[key]=positions.get(key,0)+1;col['position']=positions[key]
    # Sequence counters are not MVCC data; verify against the capture window separately.
    for seq in x.get('sequences') or []:seq.pop('last_value',None)
    return x

def table_hash_query(table):
    name=ident(table['schema'])+'.'+ident(table['name'])
    return 'COPY (SELECT pg_catalog.to_jsonb(t)::text FROM '+name+' t ORDER BY pg_catalog.to_jsonb(t)::text COLLATE pg_catalog."C") TO STDOUT'

def digest_stream(stream,limit=MAX_BYTES):
    h=hashlib.sha256();size=0;rows=0
    for block in iter(lambda:stream.read(1024*1024),b''):
        size+=len(block);require(size<=limit,'STREAM_LIMIT_EXCEEDED');h.update(block);rows+=block.count(b'\n')
    return {'sha256':h.hexdigest(),'bytes':size,'rows':rows}

def safe_code(exc):return str(exc) if isinstance(exc,Stop) else 'OPERATION_FAILED_DETAILS_SUPPRESSED'

def missing_grant_sql(source,actual):
    """Reproduce only missing owner-issued namespace / identity-sequence grants."""
    owners={(t['schema'],t['name']):t['owner'] for t in source['tables'] if t['relkind']=='S'}
    statements=[]
    for category in ['schema_grants','grants']:
        for g in source[category] or []:
            if g in (actual[category] or []):continue
            if category=='schema_grants':
                require(g['grantor']==g['owner'] and g['privilege_type'] in ['CREATE','USAGE'],'NAMESPACE_GRANT_REQUIRES_REVIEW')
                target='SCHEMA '+ident(g['schema'])
            else:
                key=(g['schema'],g['name'])
                if key not in owners:continue
                require(g['grantor']==owners[key] and g['privilege_type'] in ['SELECT','USAGE','UPDATE'],'SEQUENCE_GRANT_REQUIRES_REVIEW')
                target='SEQUENCE '+ident(key[0])+'.'+ident(key[1])
            grantee='PUBLIC' if g['grantee']=='PUBLIC' else ident(g['grantee'])
            statements.append('BEGIN; SET LOCAL ROLE '+ident(g['grantor'])+'; GRANT '+g['privilege_type']+' ON '+target+' TO '+grantee+(' WITH GRANT OPTION' if g['is_grantable'] else '')+'; COMMIT;')
    return statements

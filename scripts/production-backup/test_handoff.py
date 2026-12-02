import datetime,hashlib,io,json,os,subprocess,tarfile,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from common import *
from receiver import receive,prune,validate_receipt

class HandoffTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory(prefix='lilly-proposal-tests-');cls.root=Path(cls.temp.name)
        cls.keys=cls.root/'keys';cls.keys.mkdir(mode=0o700);cls.key=cls.keys/'private.pem';cls.cert=cls.keys/'public.pem'
        p=subprocess.run(['openssl','req','-x509','-newkey','rsa:3072','-nodes','-keyout',str(cls.key),'-out',str(cls.cert),'-days','30','-subj','/CN=Synthetic Backup Handoff Tests'],capture_output=True)
        if p.returncode:raise RuntimeError('Synthetic crypto setup unavailable')
        cls.key.chmod(0o600);cls.recipient=validate_certificate(cls.cert)
    @classmethod
    def tearDownClass(cls):cls.temp.cleanup()
    def encrypt(self,raw):
        p=subprocess.run(encrypt_command(self.cert),input=raw,capture_output=True);self.assertEqual(p.returncode,0);return p.stdout
    def decrypt(self,raw,key=None):return subprocess.run(['openssl','cms','-decrypt','-binary','-inform','DER','-inkey',str(key or self.key)],input=raw,capture_output=True)
    def bundle(self,mutate=None):
        now=datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0);bid='lilly-'+now.strftime('%Y%m%dT%H%M%SZ')+'-123-1'
        raw={bid+'.dump.p7m':self.encrypt(b'PGDMP_SYNTHETIC_ONLY'),bid+'.manifest.json.p7m':self.encrypt(b'{"synthetic":true}')}
        receipt={'formatVersion':1,'backupId':bid,'productionRef':PROD_REF,'createdUTC':now.isoformat(),'expiresUTC':(now+datetime.timedelta(days=7)).isoformat(),'sourceCommit':'a'*40,'runId':'123','runAttempt':'1','recipientCertificateSha256':self.recipient,'files':{k:{'bytes':len(v),'sha256':hashlib.sha256(v).hexdigest()} for k,v in raw.items()}}
        if mutate:mutate(raw,receipt)
        raw[bid+'.receipt.json']=json.dumps(receipt).encode();stream=io.BytesIO()
        with tarfile.open(fileobj=stream,mode='w') as archive:
            for name,content in raw.items():
                info=tarfile.TarInfo(name);info.size=len(content);archive.addfile(info,io.BytesIO(content))
        stream.seek(0);return bid,stream
    def test_real_authenticated_encryption_roundtrip(self):
        raw=b'SYNTHETIC_NO_PATIENT_DATA\x00\n'*3000;cipher=self.encrypt(raw)
        self.assertNotIn(raw[:40],cipher);p=self.decrypt(cipher);self.assertEqual(p.returncode,0);self.assertEqual(p.stdout,raw)
    def test_tampered_ciphertext_is_rejected(self):
        cipher=bytearray(self.encrypt(b'SYNTHETIC'*2000));cipher[len(cipher)//2]^=1
        self.assertNotEqual(self.decrypt(bytes(cipher)).returncode,0)
    def test_wrong_recipient_key_is_rejected(self):
        key=self.keys/'wrong.pem';p=subprocess.run(['openssl','genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:3072','-out',str(key)],capture_output=True);self.assertEqual(p.returncode,0)
        self.assertNotEqual(self.decrypt(self.encrypt(b'SYNTHETIC'),key).returncode,0)
    def test_production_target_and_pooler_only(self):
        for url in ['postgresql://postgres:synthetic@localhost/postgres',f'postgresql://postgres:synthetic@db.sykxgksagbhmfrzbbtfe.supabase.co/postgres',f'postgresql://postgres:synthetic@db.{PROD_REF}.supabase.co/postgres?sslmode=disable',f'postgresql://postgres:synthetic@db.{PROD_REF}.supabase.co:6543/postgres']:
            with self.assertRaises(Stop):connection_parts(url)
        self.assertEqual(connection_parts(f'postgresql://postgres:synthetic@db.{PROD_REF}.supabase.co:5432/postgres')[0],f'db.{PROD_REF}.supabase.co')
    def test_error_output_cannot_echo_unknown_exception(self):
        self.assertEqual(safe_code(ValueError('password=SHOULD_NOT_APPEAR')),'OPERATION_FAILED_DETAILS_SUPPRESSED')
    def test_identifier_escaping(self):
        self.assertEqual(ident('a"b'),'"a""b"');self.assertEqual(literal("a'b"),"'a''b'")
    def test_real_receiver_accepts_hashes_and_refuses_overwrite(self):
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            base=Path(d);bid,stream=self.bundle();self.assertEqual(receive(stream,base,bid,self.recipient),{'backupId':bid,'ciphertextVerified':True})
            self.assertEqual(stat_mode(base/bid),0o700)
            _,stream=self.bundle()
            with self.assertRaises(Stop):receive(stream,base,bid,self.recipient)
    def test_receiver_hash_tamper_rejected_without_publication(self):
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            base=Path(d);bid,stream=self.bundle(lambda raw,r:raw.update({next(iter(raw)):self.encrypt(b'TAMPERED_SYNTHETIC')}))
            with self.assertRaises(Stop):receive(stream,base,bid,self.recipient)
            self.assertEqual(list(base.iterdir()),[])
    def test_receiver_path_traversal_rejected(self):
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            bid,stream=self.bundle(lambda raw,r:raw.update({'../escape':b'bad'}))
            with self.assertRaises(Stop):receive(stream,Path(d),bid,self.recipient)
            self.assertFalse((Path(d).parent/'escape').exists())
    def test_receiver_link_rejected(self):
        now=datetime.datetime.now(datetime.timezone.utc);bid='lilly-'+now.strftime('%Y%m%dT%H%M%SZ')+'-123-1';stream=io.BytesIO()
        with tarfile.open(fileobj=stream,mode='w') as a:
            item=tarfile.TarInfo(bid+'.dump.p7m');item.type=tarfile.SYMTYPE;item.linkname='/etc/passwd';a.addfile(item)
        stream.seek(0)
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            with self.assertRaises(Stop):receive(stream,Path(d),bid,self.recipient)
    def test_retention_removes_only_expired_complete_bundle(self):
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            base=Path(d);bid,stream=self.bundle();receive(stream,base,bid,self.recipient)
            unrelated=base/'unrelated';unrelated.mkdir();(unrelated/'keep').write_text('synthetic')
            self.assertEqual(prune(base),0)
            self.assertEqual(prune(base,datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=8)),1)
            self.assertTrue((unrelated/'keep').exists())
    def test_normalization_keeps_grants_constraints_and_sequence_definition(self):
        c={'columns':[{'schema':'public','name':'a','position':4}],'sequences':[{'last_value':5,'increment_by':1}],'grants':[{'grantee':'anon','privilege_type':'SELECT'}],'constraints':[{'definition':'CHECK (id>0)'}]}
        n=normalize_catalog(c);self.assertEqual(n['columns'][0]['position'],1);self.assertNotIn('last_value',n['sequences'][0]);self.assertEqual(n['grants'],c['grants']);self.assertEqual(n['constraints'],c['constraints'])
    def test_hosted_backup_main_refuses_local_execution(self):
        p=subprocess.run([sys_executable(),str(Path(__file__).parent/'backup_job.py')],env={'PATH':os.environ['PATH']},capture_output=True,text=True)
        self.assertNotEqual(p.returncode,0);self.assertIn('PROTECTED_GITHUB_EXECUTION_REQUIRED',p.stderr)

def stat_mode(path):return path.stat().st_mode&0o777
def sys_executable():import sys;return sys.executable

if __name__=='__main__':unittest.main()

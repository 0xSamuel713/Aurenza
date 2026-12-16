"""Real Firefox profile, ephemeral keys, isolated outputs and damage checks."""
from driver import APP, TMP, run
from pathlib import Path
import subprocess, tempfile, os, uuid, shutil, hashlib, io, zipfile, gzip, struct
profiles=Path(os.environ['LOCALAPPDATA'])/'SereinPhase3/Profiles'
tag='test'+uuid.uuid4().hex
original=profiles/tag
restored=profiles/(tag+'R')
legacy=profiles/(tag+'L')
utf8_old=profiles/(tag+'U')
def call(*args,success=True):
    result=subprocess.run([APP.parent/'Aurenza-Backup.exe',*args],capture_output=True,timeout=120)
    if (result.returncode==0)!=success:
        raise AssertionError((args,result.returncode,result.stderr.decode('utf8',errors='replace')[-300:]))
def digest(path):
    with path.open('rb') as f: return hashlib.file_digest(f,'sha256').digest()
with tempfile.TemporaryDirectory(dir=TMP) as temp:
    path=Path(temp)
    key=path/'identity.key'
    pub=path/'identity.key.pub'
    out=path/'profile.age'
    original.mkdir(parents=True)
    try:
        call('keygen',key)
        call('keygen',key,success=False)
        with run(original) as dr:
            dr.chrome('Services.prefs.setStringPref("serein.rules","||test-private.example^"); Services.prefs.savePrefFile(null);')
            call('save',tag,pub,out,success=False)
            assert not out.exists()
        (original/'serein-network').mkdir()
        (original/'serein-network/routes.json').write_bytes(os.urandom(56))
        (original/'serein-ai').mkdir()
        (original/'serein-ai/records.json').write_bytes(os.urandom(32))
        (original/'serein-wallet').mkdir()
        (original/'serein-wallet/vault.json').write_bytes(os.urandom(32))
        # Cross the old archive ceiling without committing a fixture.
        with (original/"大文件.bin").open("wb") as f:
            f.truncate(513*1024*1024)
            f.seek(-32,2); f.write(os.urandom(32))
        call('save',tag,pub,out)
        assert b'test-private.example' not in out.read_bytes()
        age=APP.parent/'age/age.exe'
        # The decrypted header must be binary even on UTF-8 Windows runners.
        assert subprocess.check_output([age,'-d','-i',key,out]).startswith(b'SEREIN4\n')
        entry=b'prefs.js'
        body=b'// CP65001'
        packed=struct.pack('<ii',162,len(entry))+entry+struct.pack('<q',len(body))+body+struct.pack('<iiq',0,1,len(body))
        for n in (2,1):
            old=path/f'utf8-{n}.age'
            raw=b'\xef\xbb\xbf'*n+b'SEREIN4\n'+gzip.compress(packed)
            subprocess.run([age,'-r',pub.read_text().strip(),'-o',old],input=raw,check=True)
            call('restore',utf8_old.name,key,old,success=n==1)
            assert utf8_old.exists()==(n==1)
        assert (utf8_old/'prefs.js').read_bytes()==body
        call('save',tag,pub,out,success=False)
        broken=path/'broken.age'
        broken.write_bytes(out.read_bytes()[:-5])
        call('restore',restored.name,key,broken,success=False)
        assert not restored.exists()
        incompatible=path/'incompatible.age'
        packed=io.BytesIO()
        with zipfile.ZipFile(packed,"w") as z:
            z.writestr(".serein-version","3:999")
            z.writestr("prefs.js",b"")
        subprocess.run([APP.parent/'age/age.exe','-r',pub.read_text().strip(),'-o',incompatible],input=packed.getvalue(),check=True)
        call("restore",restored.name,key,incompatible,success=False)
        assert not restored.exists()
        for idx,entry in enumerate(("serein-wallet/vault.json","../escape","serein-ai/log","serein-network/routes.json",None)):
            packed=io.BytesIO()
            with zipfile.ZipFile(packed,"w") as z:
                z.writestr(".serein-version","3:162")
                z.writestr("prefs.js",b"// legacy")
                if entry:z.writestr(entry,b"excluded")
            archive=path/f"v3-{idx}.age"
            subprocess.run([APP.parent/'age/age.exe','-r',pub.read_text().strip(),'-o',archive],input=packed.getvalue(),check=True)
            call("restore",legacy.name,key,archive,success=entry is None)
            assert legacy.exists()==(entry is None)
        assert (legacy/'prefs.js').read_bytes()==b"// legacy"
        call('restore',restored.name,key,out)
        call('restore',restored.name,key,out,success=False)
        files=[p.relative_to(restored) for p in restored.rglob('*') if p.is_file()]
        assert not (restored/"serein-wallet").exists() and not (restored/"serein-ai").exists() and not (restored/"serein-network").exists()
        for f in files: assert digest(original/f)==digest(restored/f)
        for f in ['大文件.bin','places.sqlite','cookies.sqlite','key4.db','prefs.js']:
            assert Path(f) in files
        with run(restored) as dr:
            assert dr.chrome('return ChromeUtils.importESModule("resource:///modules/Serein.sys.mjs").Shield.rules==="||test-private.example^"')
        print('Verified 513 MiB + legacy v3, exclusions, encrypted profile round trip,',len(files),'files, browser restart, lock, truncation and overwrite checks')
    finally:
        for folder in [original,restored,legacy,utf8_old]:
            assert folder.parent==profiles and folder.name.startswith(tag)
            if folder.is_dir(): shutil.rmtree(folder)

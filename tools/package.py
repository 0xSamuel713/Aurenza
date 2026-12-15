"""Build x64 launcher and the local, per-user Windows installer."""
from build import ROOT, TMP, SRC, OUT, sp, zipfile, shutil, os, sys, Path
import hashlib,json
from prepare import fetch
import tempfile
CSC=Path(os.environ['SystemRoot'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
def logo():
    spec=ROOT/'tools/branding'
    cache=TMP/'branding'
    cache.mkdir(exist_ok=True)
    lock=cache/'package-lock.json'
    if not (cache/'node_modules/@resvg/resvg-js').exists() or not lock.exists() or lock.read_bytes()!=(spec/lock.name).read_bytes():
        for name in ['package.json','package-lock.json']: shutil.copy(spec/name,cache)
        sp.run([shutil.which('npm.cmd'),'ci','--ignore-scripts','--no-fund','--no-audit'],cwd=cache,check=True)
    sp.run(['node',spec/'icons.cjs'],cwd=ROOT,check=True)
    shutil.copy(TMP/'Aurenza.ico',OUT)
    shutil.copy(TMP/'icon256.png',OUT/'Aurenza.png')
def compile_exe(src,dest,*flags):
    kind='exe' if src=='Backup.cs' else 'winexe'
    sp.run([CSC,'/nologo','/codepage:65001','/platform:x64','/target:'+kind,'/optimize+','/r:System.Windows.Forms.dll',
            '/win32icon:'+str(TMP/'Aurenza.ico'),'/out:'+str(dest),*flags,SRC/'windows'/src],check=True)
def package():
    OUT.mkdir(exist_ok=True,parents=True)
    logo()
    compile_exe('Launcher.cs',OUT/'Aurenza.exe')
    compile_exe('Backup.cs',OUT/'Aurenza-Backup.exe','/r:System.IO.Compression.dll')
    age=fetch('age.zip','https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-windows-amd64.zip',
              '127128b0b996b289f83515cf623665c720260cbfbb3546fbf5954e5f50b7b45f')
    with zipfile.ZipFile(age) as z:
        for name in ['age.exe','age-keygen.exe','LICENSE']: z.extract('age/'+name,OUT)
    if '--launcher' in sys.argv: return
    notices=[]
    for path in sorted((TMP/'phase2/node_modules').rglob('LICENSE')):
        package=json.loads((path.parent/'package.json').read_bytes())
        notices.append(f"{package['name']} {package['version']} ({package.get('license','see below')})\n"+path.read_text(encoding='utf8'))
    assert any('@ghostery/adblocker ' in s for s in notices)
    (OUT/'Shields-LICENSES.txt').write_text('\n\n'.join(notices),encoding='utf8')
    for name in ['NOTICE.md','LICENSE','README.md']:
        shutil.copy(ROOT/name,OUT)
    docs=OUT/'docs'
    (docs/'bench').mkdir(exist_ok=True,parents=True)
    (docs/'brand').mkdir(exist_ok=True)
    shutil.copy(TMP/'icon128.png',docs/'brand/aurenza.png')
    for doc in (ROOT/'docs').glob('*.md'):
        shutil.copy(doc,docs)
    for report in (ROOT/'docs/bench').glob('*06[23].json'):
        shutil.copy(report,docs/'bench')
    shutil.copytree(ROOT/'filters',OUT/'filters',dirs_exist_ok=True)
    shutil.copy(TMP/'binaryen/node_modules/binaryen/LICENSE',OUT/'Binaryen-LICENSE.txt')
    licenses=[]
    for path in sorted((TMP/'wallet/node_modules').rglob('LICENSE*')):
        if not (path.parent/'package.json').exists():continue
        dep=json.loads((path.parent/'package.json').read_bytes())
        licenses.append(dep['name']+' '+dep['version']+'\n'+path.read_text(encoding="utf8"))
    assert len(licenses)>=9
    (OUT/'Wallet-LICENSES.txt').write_text('\n\n'.join(licenses),encoding="utf8")
    archive=TMP/'payload.zip'
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for path in sorted(OUT.rglob('*')):
            if path.is_file(): z.write(path,path.relative_to(OUT))
    dest=OUT.parent/'Aurenza-0.6.3-win64-Setup.exe'
    compile_exe('Setup.cs',dest,'/r:System.IO.Compression.dll','/resource:'+str(archive)+',payload',SRC/'windows/ShellIdentity.cs')
    with tempfile.TemporaryDirectory(dir=TMP) as tmp:
        extracted=Path(tmp)/'install'
        sp.run([dest,'--extract',extracted],check=True)
        def hashes(base):
            result={}
            for p in base.rglob('*'):
                if p.is_file():
                    with p.open('rb') as f: result[p.relative_to(base)]=hashlib.file_digest(f,'sha256').hexdigest()
            return result
        assert hashes(extracted)==hashes(OUT)
        assert sp.run([dest,'--extract',extracted]).returncode!=0
        print('Verified installer payload and overwrite protection')
    with dest.open('rb') as f: digest=hashlib.file_digest(f,'sha256').hexdigest()
    dest.with_suffix('.sha256').write_text(digest+'  '+dest.name+'\n')
    print(dest.name,dest.stat().st_size,digest)
if __name__=='__main__': package()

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
    compile_exe('Launcher.cs',OUT/'Aurenza.exe',SRC/'windows/Storage.cs')
    compile_exe('Backup.cs',OUT/'Aurenza-Backup.exe',SRC/'windows/Storage.cs','/r:System.IO.Compression.dll')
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
    for name in ['NOTICE.md','LICENSE','README.md','SECURITY.md','THIRD_PARTY_NOTICES','BUILD_GUIDE.md','PRIVACY.md','CHANGELOG.md','ROADMAP.md','CONTRIBUTING.md','CODE_OF_CONDUCT.md']:
        shutil.copy(ROOT/name,OUT)
    docs=OUT/'docs'
    (docs/'bench').mkdir(exist_ok=True,parents=True)
    (docs/'brand').mkdir(exist_ok=True)
    shutil.copy(TMP/'icon128.png',docs/'brand/aurenza.png')
    shutil.copy(ROOT/'docs/brand/home-070.png',docs/'brand')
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
    from msi import build_msi,checksum,NAME
    (OUT/'aurenza-rc.install').write_text(NAME)
    from release_checks import check,inventory
    check()
    inventory()
    build_msi(compile_exe)
    archive=OUT.parent/(NAME+'-Portable.zip')
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=4) as z:
        for path in sorted(OUT.rglob('*')):
            if path.is_file() and path.name!='aurenza-rc.install':z.write(path,'Aurenza/'+path.relative_to(OUT).as_posix())
        z.writestr('Aurenza/portable.flag','Profiles in Data')
    with zipfile.ZipFile(archive) as z:assert z.testzip() is None
    checksum(archive)
if __name__=='__main__': package()

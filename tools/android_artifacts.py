"""Stage verified ARM64 archives only, never a signing key."""
from pathlib import Path
import zipfile,hashlib,shutil,sys,io,struct,json
root=Path(__file__).resolve().parents[1]
review=sys.argv[1:]==['--review']
if sys.argv[1:] and not review:raise SystemExit('Expected --review or no arguments')
out=root/'dist'/('Review' if review else 'Phase7')
out.mkdir(parents=True,exist_ok=True)
def check(condition,label):
    if not condition:raise ValueError(label)

def inspect(z,prefix):
    names=z.namelist()
    check(z.testzip() is None and len(names)==len(set(names)),'Corrupt or duplicate ZIP entries')
    check(not any(n.lower().endswith(('.jks','.keystore','.pem','.pfx','.key','.p12')) for n in names),'Key file')
    libs=[n for n in names if n.startswith(prefix+'lib/') and n.endswith('.so')]
    check(prefix+'lib/arm64-v8a/libxul.so' in libs,'Missing Gecko')
    for name in libs:
        check(name.startswith(prefix+'lib/arm64-v8a/'),'Unexpected ABI')
        with z.open(name) as f:
            header=f.read(64)
            check(header[:6]==b'\x7fELF\x02\x01' and struct.unpack_from('<H',header,18)[0]==183,name)
            offset=struct.unpack_from('<Q',header,32)[0]
            size,count=struct.unpack_from('<HH',header,54)
            check(size==56 and 0<count<1024,name)
            f.seek(offset)
            segments=list(struct.iter_unpack('<IIQQQQQQ',f.read(size*count)))
            loads=[s for s in segments if s[0]==1]
            check(loads and all(s[-1]>=16384 and (s[2]-s[3])%16384==0 for s in loads),name+' ELF alignment')
    assets=prefix+'assets/'
    video=assets+'video/'
    sources=root/'android/app/src/main/assets/video'
    for name in ('manifest.json','network.js','skip.js','cards.css'):
        check(z.read(video+name)==(sources/name).read_bytes(),'Video Shield asset mismatch: '+name)
    parser=(root/'src/shields/VideoData.sys.mjs').read_text(encoding='utf-8')
    expected=[line.removeprefix('export ') for line in parser.splitlines()]
    check(z.read(video+'parser.js').decode('utf-8').splitlines()==expected,'Video Shield parser mismatch')
    rules=assets+'rules/'
    app=root/'android/app'
    for name in ('manifest.json','manager.js','worker.js','policy.js','cosmetic.js'):
        check(z.read(rules+name)==(app/'src/main/assets/rules'/name).read_bytes(),'List asset mismatch: '+name)
    for name in ('engine.js','easylist.json','easyprivacy.json'):
        check(z.read(rules+name)==(app/'build/generated/ruleAssets/rules'/name).read_bytes(),'List build mismatch: '+name)
    for name in ('easylist','easyprivacy'):
        data=json.loads(z.read(rules+name+'.json'))
        digest=hashlib.sha256((root/'filters'/(name+'.txt')).read_bytes()).hexdigest()
        check(data['sha']==digest and data['count']>=25000,'Invalid bundled list: '+name)
    notices=z.read(assets+'licenses/lists.txt')
    check(b'CC BY-SA 3.0' in notices and b'@ghostery/adblocker ' in notices,'List notices missing')
    with zipfile.ZipFile(io.BytesIO(z.read(assets+'omni.ja'))) as omni:
        check(omni.getinfo('chrome/toolkit/content/global/license.html').file_size>1000,'Gecko notices')
    def notice(file):
        return z.read(assets+'licenses/'+file+'.txt').decode('utf-8')
    index=notice('components')
    ids=[line.split()[0] for line in (root/'android/app/runtime.sha256').read_text().splitlines()]
    check(all(i+'  ' in index for i in ids),'Runtime notices')
    check(notice('mpl')==(root/'LICENSE').read_bytes().decode('utf8'),'MPL')
    check('Apache License' in notice('apache'),'Apache')
    google=notice('google')
    check(all(i in google for i in ids if i.startswith('com.google.android.gms:')),'Google notices')
    if prefix:check('BundleConfig.pb' in names,'Missing bundle metadata')
    if prefix or review:
        check(not any(n.upper().endswith(('.RSA','.DSA','.EC','.SF')) for n in names),'Unexpected JAR signature')
        if not prefix:
            # v2/v3 signatures are outside META-INF, just before the central directory.
            z.fp.seek(z.start_dir-16)
            check(z.fp.read(16)!=b'APK Sig Block 42','Unexpected APK signing block')
    print(len(libs),'ARM64 libraries with 16 KiB ELF alignment,',len(ids),'runtime notices')

apk=('apk/release/app-release-unsigned.apk','unsigned.apk','') if review else ('apk/debug/app-debug.apk','debug.apk','')
for part,suffix,prefix in [apk,('bundle/release/app-release.aab','unsigned.aab','base/')]:
    src=root/'android/app/build/outputs'/part
    with zipfile.ZipFile(src) as z:
        inspect(z,prefix)
    dst=out/('Aurenza-0.7.0-rc.1-android-arm64-'+suffix)
    shutil.copyfile(src,dst)
    with dst.open('rb') as f:digest=hashlib.file_digest(f,'sha256').hexdigest()
    dst.with_name(dst.name+'.sha256').write_text(digest+'  '+dst.name+'\n')
    print(dst.name,digest)

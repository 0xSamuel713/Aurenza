"""Stage verified ARM64 archives only, never a signing key."""
from pathlib import Path
import zipfile,hashlib,shutil
root=Path(__file__).resolve().parents[1]
out=root/'dist/Phase7'
out.mkdir(parents=True,exist_ok=True)
for part,suffix,prefix in [('apk/debug/app-debug.apk','debug.apk',''),('bundle/release/app-release.aab','unsigned.aab','base/')]:
    src=root/'android/app/build/outputs'/part
    with zipfile.ZipFile(src) as z:
        assert z.testzip() is None
        assert prefix+'lib/arm64-v8a/libxul.so' in z.namelist()
        assert prefix+'assets/omni.ja' in z.namelist()
        assert not any(p.endswith(('.jks','.keystore','.pem')) for p in z.namelist())
        if prefix:
            assert 'BundleConfig.pb' in z.namelist()
            assert not any(p.endswith(('.RSA','.DSA','.EC')) for p in z.namelist())
    dst=out/('Aurenza-0.7.0-rc.1-android-arm64-'+suffix)
    shutil.copyfile(src,dst)
    with dst.open('rb') as f:digest=hashlib.file_digest(f,'sha256').hexdigest()
    dst.with_name(dst.name+'.sha256').write_text(digest+'  '+dst.name+'\n')
    print(dst.name,digest)

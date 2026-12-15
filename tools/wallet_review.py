"""Independent rerunnable dependency checks. Not a third-party security audit."""
from pathlib import Path
import subprocess, json, shutil, hashlib
root=Path(__file__).resolve().parents[1]
for area in ('wallet','wallet-tests'):
    lock=root/'tools'/area/'package-lock.json'
    work=root/'.build'/area
    assert (work/'package-lock.json').read_bytes()==lock.read_bytes()
    packages=json.loads(lock.read_bytes())['packages']
    for name,entry in packages.items():
        if not name:continue
        assert entry['resolved'].startswith("https://registry.npmjs.org/")
        assert entry.get('integrity','').startswith('sha512-')
        assert not entry.get('hasInstallScript')
        meta=json.loads((work/name/'package.json').read_bytes())
        assert meta['version']==entry['version']
    print(area,len(packages)-1,'locked packages. Lock SHA-256',hashlib.sha256(lock.read_bytes()).hexdigest(),flush=True)
    for args in [['audit','--audit-level=low'],['audit','signatures']]:
        subprocess.run([shutil.which('npm.cmd'),*args],cwd=work,check=True)
print('Registry checks complete. Mainnet signing remains disabled.')

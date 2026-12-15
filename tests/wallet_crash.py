"""Terminate only this test's disposable headless Gecko instance after a verified write."""
from wallet import run,TMP,prefs,wallet,Path,tempfile,secrets
import time,subprocess
with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as tmp:
 password=secrets.token_urlsafe(26)
 path=Path(tmp)/'serein-wallet/vault.json'
 with run(tmp,extra_prefs=prefs) as d:
    addr=wallet(d,"await cmd('init',{password:a[0]});await cmd('add',{type:'new',label:'crash'});return w.account.evm",password)
    backup=Path(tmp)/'offline.serein'
    wallet(d,"await w.backup(a[0])",str(backup))
    assert backup.read_bytes()==path.read_bytes()
    assert wallet(d,"return (await cmd('verify',{file:await w.read(a[0]),password:a[1]})).count",str(backup),password)==1
    # Driver owns the subprocess. Do not identify any process by image name.
    d.process.kill();d.process.wait(10)
 time.sleep(1)
 with run(tmp,extra_prefs=prefs) as d:
    assert wallet(d,"await cmd('unlock',{password:a[0]});return w.account.evm===a[1]",password,addr)
    print("Independent encrypted backup and forced browser restart after completed write passed")

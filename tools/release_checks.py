"""Local production gates, no network or personal profiles. Output never includes detected secrets."""
import json,hashlib,re,base64,subprocess as sp
from pathlib import Path
from build import ROOT,OUT
def inventory():
    components=[]
    seen=set()
    def add(kind,name,version,algo=None,value=None):
        if (name,version) in seen:return
        seen.add((name,version))
        item=dict(type=kind,name=name,version=version)
        if algo:item["hashes"]=[{"alg":algo,"content":value}]
        components.append(item)
    for path in [ROOT/'tools'/n/'package-lock.json' for n in ['','wallet','shields','branding']]:
        for key,p in json.loads(path.read_bytes())['packages'].items():
            if not key:continue
            alg,value=p['integrity'].split('-',1)
            add('library',key.split('node_modules/')[-1],p['version'],alg.upper().replace('SHA','SHA-'),base64.b64decode(value).hex())
    for mod,ver in re.findall(r'^\s*([\w./-]+) (v[\w.+-]+)',(ROOT/'src/tunnel/go.mod').read_text(),re.M):
        add('library',mod,ver)
    add('framework','Mozilla Firefox Windows x64 zh-CN','162.0.1','SHA-256','66e1f620d479ee041eb9a2e5764695fb0a091abe513109dcc0d208a8b8d98bb2')
    for name,v in [('age','1.4.0'),('Tor','0.4.9.18'),('Go','1.27.5'),('Rush','dbcbfa8177fb3529bbf709d6c8452941b71305d5'),('WiX','3.14.1')]:
        add('application',name,v)
    for p in sorted(OUT.rglob('*')):
        if p.is_file() and p.name!='sbom.cdx.json':
            with p.open('rb') as f:digest=hashlib.file_digest(f,'sha256').hexdigest()
            add('file',p.relative_to(OUT).as_posix(),'0.7.0-rc.1','SHA-256',digest)
    data={"bomFormat":"CycloneDX","specVersion":"1.5","version":1,
          "metadata":{"component":{"type":"application","name":"Aurenza Windows x64","version":"0.7.0-rc.1"}},"components":components}
    (OUT/'sbom.cdx.json').write_text(json.dumps(data,indent=2)+'\n','utf8')
    print('SBOM entries',len(components))
def check():
    prefs=json.loads((ROOT/'src/defaults.json').read_bytes())
    for key in ['toolkit.telemetry.enabled','datareporting.healthreport.uploadEnabled','browser.tabs.crashReporting.sendReport','serein.web3.enabled','serein.ai.enabled']:
        if prefs.get(key,False) is not False:raise ValueError(key)
    pattern=re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|(?:ghp_|github_pat_|sk-proj-)[\w-]{32,}|AKIA[A-Z0-9]{16}')
    count=0
    for folder in ['src','config','tools','android/app/src','tests','.github','website']:
        for p in (ROOT/folder).rglob('*'):
            if not p.is_file() or p.suffix in {'.pyc','.png'}:continue
            if pattern.search(p.read_bytes()):raise RuntimeError("Review possible credential in "+str(p.relative_to(ROOT)))
            if p.suffix in {'.js','.cjs','.mjs'}:sp.run(['node','--check',p],check=True)
            if p.suffix=='.py':compile(p.read_bytes(),str(p),'exec')
            count+=1
    print('Static syntax and credential-pattern checks:',count,'files inspected')
if __name__=='__main__':
    check()
    if OUT.exists():inventory()

"""Reproducible Windows userspace tunnel. No driver or system installation."""
from prepare import ROOT,TMP,fetch
import subprocess as sp,hashlib,os
from pathlib import Path
def native(out):
    exe=TMP/'go/bin/go.exe'
    if not exe.exists():
        archive=fetch('go.zip','https://go.dev/dl/go1.27.5.windows-amd64.zip','d32fac0b088b92c35df5c230fd5e8a71f3b68c5196c5c53dd349cbcb989e1847')
        sp.run(['tar.exe','-xf',archive,'-C',TMP],check=True)
    env=dict(os.environ,GOENV="off",GOTOOLCHAIN="local",GOPATH=str(TMP/'wgcache'),GOCACHE=str(TMP/'wgbuild'),CGO_ENABLED="0",GOWORK="off")
    def go(*args):
        return sp.check_output([exe,*args],cwd=ROOT/'src/tunnel',env=env).decode('utf8').strip()
    if 'go1.27.5 windows/amd64' not in go('version'):raise RuntimeError("Unexpected Go toolchain")
    opt=['-mod=readonly','-buildvcs=false','-trimpath']
    go('mod','verify')
    print(go('test',*opt,'./...'))
    go('test','-c',*opt,'-o',TMP/'peer.exe')
    import tarfile
    archive=fetch("tor.tar.gz","https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-windows-x86_64-16.0.4.tar.gz","a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9")
    with tarfile.open(archive) as bundle:
        for name in ["tor/tor.exe","docs/tor.txt","docs/openssl.txt","docs/libevent.txt","docs/zlib.txt"]:
            dest=out/"tor"/Path(name).name
            dest.parent.mkdir(exist_ok=True)
            dest.write_bytes(bundle.extractfile(name).read())
    target=out/'AurenzaTunnel.exe'
    go('build',*opt,'-ldflags=-s -w','-o',target,'.')
    parts=["Go 1.27.5\n"+(TMP/'go/LICENSE').read_text('utf8')]
    modules=go('list','-deps','-mod=readonly','-f','{{if .Module}}{{if not .Module.Main}}{{.Module.Path}} {{.Module.Version}}|{{.Module.Dir}}{{end}}{{end}}','.')
    for line in sorted(set(modules.splitlines())):
        if '|' not in line:continue
        name,directory=line.split('|')
        files=[p for p in Path(directory).glob('*') if p.is_file() and p.stem.lower() in ('license','copying','notice')]
        if not files:raise ValueError("Missing license for "+name)
        parts.append(name+'\n'+'\n'.join(p.read_text('utf8') for p in files))
    (out/'Network-LICENSES.txt').write_text('\n\n'.join(parts),encoding='utf8')
    return hashlib.sha256(target.read_bytes()).hexdigest()

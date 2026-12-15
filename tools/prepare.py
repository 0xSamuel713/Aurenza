"""Local Windows x64 bootstrap. No registry, system PATH or global package changes."""
import hashlib, os, shutil, subprocess as sp
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
TMP = ROOT/'.build'
TARGET = 'x86_64-pc-windows-gnu'
RUST = TMP/'rust'
RUSH = TMP/'rush'
ENGINE = TMP/'mozilla16201/core'
REV = 'dbcbfa8177fb3529bbf709d6c8452941b71305d5'
HASHES = {
    'cargo':'1c7b751ed40c744358beccc09cd037663ccc25a351c03ed1ab4c19defd4fecf6',
    'rustc':'3e84b041b5b76875d43338a2cb995cf3e1fdf6f304b924b4ee7511cec29df7fd',
    'rust-std':'49923c3f324b2aec63e5bfc0da27f7c8481b07ea08814eb06ace468e5ad55915',
    'rust-mingw':'3bceb0ec7f1082542dab7e746446f3c7d9e441f9a252894dd335bb20faac5421',
}
def fetch(name,url,sha):
    path=TMP/name
    if not path.exists():
        sp.run(['curl.exe','--retry','3','-fsSL','--proto','=https','-o',path,url],check=True)
    if hashlib.sha256(path.read_bytes()).hexdigest()!=sha:
        raise ValueError('Hash mismatch: '+name)
    return path

def prepare():
    TMP.mkdir(exist_ok=True)
    (TMP/'binaryen').mkdir(exist_ok=True)
    for name in ['package.json','package-lock.json']:
        shutil.copy(ROOT/'tools'/name,TMP/'binaryen')
    sp.run([shutil.which('npm.cmd'),'ci','--ignore-scripts','--no-audit','--no-fund'],cwd=TMP/'binaryen',check=True)
    installer=fetch('firefox-162.0.1.exe','https://archive.mozilla.org/pub/firefox/releases/162.0.1/win64/zh-CN/Firefox%20Setup%20162.0.1.exe',
                    '66e1f620d479ee041eb9a2e5764695fb0a091abe513109dcc0d208a8b8d98bb2')
    sp.run([shutil.which('pwsh') or 'powershell.exe','-NoProfile','-Command',
            "$s=Get-AuthenticodeSignature .build/firefox-162.0.1.exe; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notlike 'CN=Mozilla Corporation,*'){exit 1}"],cwd=ROOT,check=True)
    if not (ENGINE/'xul.dll').exists():
        seven=shutil.which('7z') or os.environ.get('SEVENZIP') or r'C:\Program Files\AMD\CIM\Bin64\7z.exe'
        sp.run([seven,'x','-y','-o'+str(TMP/'mozilla16201'),installer],check=True)
    for pkg,sha in HASHES.items():
        name=pkg+'-1.100.1-'+TARGET
        path=fetch(pkg+'.tgz','https://static.rust-lang.org/dist/2026-11-27/'+name+'.tar.gz',sha)
        if not (TMP/name/'components').exists():
            sp.run(['tar.exe','-xzf',path],cwd=TMP,check=True)
        for component in (TMP/name/'components').read_text().splitlines():
            shutil.copytree(TMP/name/component,RUST,dirs_exist_ok=True)
    if not RUSH.exists():
        sp.run(['git','clone','https://github.com/rush-rs/rush.git',RUSH],check=True)
        sp.run(['git','checkout',REV],cwd=RUSH,check=True)
    if sp.check_output(['git','rev-parse','HEAD'],cwd=RUSH,text=True).strip()!=REV:
        raise ValueError('Unexpected Rush checkout')
    # Keep upstream untouched. Expose only explicitly named policy functions.
    mini=TMP/'compiler'
    mini.mkdir(exist_ok=True)
    for name in ('rush-parser','rush-analyzer','rush-compiler-wasm'):
        shutil.copytree(RUSH/'crates'/name,mini/name,dirs_exist_ok=True)
    manifest=(RUSH/'Cargo.toml').read_text()
    (mini/'Cargo.toml').write_text('[workspace]\nresolver="2"\nmembers=["rush-parser","rush-analyzer","rush-compiler-wasm"]\n'+manifest[manifest.index('package.authors'):])
    shutil.copy(RUSH/'Cargo.lock',mini)
    file=mini/'rush-compiler-wasm/src/compiler.rs'
    src=file.read_text()
    anchor='self.functions.insert(node.name, func_idx.clone());'
    assert src.count(anchor)==1
    file.write_text(src.replace(anchor,anchor+'''
        if node.name.starts_with("api_") {
            self.export_section.push([
                &node.name.len().to_uleb128()[..], node.name.as_bytes(),
                &[0], &func_idx[..]
            ].concat());
        }'''))
    # GNU ld bundled with rust-mingw cannot read non-ANSI paths.
    import tempfile
    with tempfile.TemporaryDirectory() as scratch:
        link=Path(scratch)/'workspace'
        def local_copy(src,dst):
            try: os.link(src,dst)
            except OSError: shutil.copyfile(src,dst)
        shutil.copytree(RUST,link/'rust',copy_function=local_copy)
        shutil.copytree(mini,link/'compiler',ignore=shutil.ignore_patterns('target'))
        compile_rush(link)
        shutil.copy(link/'compiler/target/release/rush-compiler-wasm.exe',TMP)

def compile_rush(link):
    mini=link/'compiler'
    rust=link/'rust'
    env=dict(os.environ,CARGO_HOME=str(TMP/'cargo-home'),CARGO_TARGET_DIR=str(mini/'target'),PATH=str(rust/'bin')+os.pathsep+os.environ['PATH'])
    for cmd in [['rustc','--version'],['cargo','--version'],['cargo','build','--release','-p','rush-compiler-wasm'],['cargo','tree','--locked','-p','rush-compiler-wasm']]:
        sp.run([rust/"bin"/(cmd[0]+".exe"),*cmd[1:]],env=env,cwd=mini,check=True)
if __name__=='__main__': prepare()



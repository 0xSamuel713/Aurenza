"""Real per-user installation. Refuse to disturb an existing RC or user defaults."""
import subprocess as sp,tempfile,winreg,hashlib,os,json
from driver import APP,TMP,ROOT,Path
name='Aurenza-0.7.0-rc.1-win64'
exe=APP.parents[1]/(name+'-Setup.exe')
def read(path,key=''):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,path) as k:return winreg.QueryValueEx(k,key)[0]
    except FileNotFoundError:return None
def defaults():
    return [read(r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations"+"\\"+scheme+r"\UserChoice",'ProgId') for scheme in ['http','https']]
def hashes(root):
    return {p.relative_to(root):hashlib.file_digest(p.open("rb"),"sha256").hexdigest()
            for p in root.rglob("*") if p.is_file()}
def run_setup(*args,expected=0):
    code=sp.run([exe,'--silent',*args],timeout=200).returncode
    print("Setup",args[0],code,flush=True)
    assert code==expected,code
key=r"Software\RegisteredApplications"
command=r"Software\Classes\AurenzaRC.https\shell\open\command"
if read(key,'Aurenza RC') or read(command):raise RuntimeError('Existing RC registration. Test in a clean Windows account.')
with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as tmp:
    base=Path(tmp)
    target=base/'本机 Aurenza RC'
    other=base/'existing'
    other.mkdir()
    data=other/'keep.txt'
    data.write_text('keep')
    before=defaults()
    run_setup('--dir',other,expected=1)
    try:
        run_setup('--dir',target,'--no-menu')
        assert read(key,'Aurenza RC') and defaults()==before
        assert read(command)=='"'+str(target/'Aurenza.exe')+'" --open "%1"',read(command)
        assert hashes(target)==hashes(APP.parent)
        print('Installed payload, HKCU protocol and unchanged default handlers passed',flush=True)
        for bad in ('javascript:alert(1)','data:text/html,x','file:///a','-profile','https://u:p@example.org'):
            assert sp.run([target/'Aurenza.exe','--open',bad],timeout=8).returncode==2
        print('Invalid associations rejected',flush=True)
        (target/'keep.txt').write_text('local')
    finally:
        if str(target) in (read(command) or ''):run_setup('--uninstall')
    assert not read(key,'Aurenza RC') and not read(command) and before==defaults()
    assert data.read_text()=='keep' and (target/'keep.txt').read_text()=='local'
    remaining=[p.relative_to(target).as_posix() for p in target.rglob('*') if p.is_file()]
    assert remaining==["keep.txt"],remaining[:10]
    print('Uninstall removed application and registration, preserved unrelated data',flush=True)

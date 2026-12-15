"""Local comparison with an optional archived build. No personal profile data."""
import os, time, pathlib, tempfile, uuid, subprocess, hashlib, shutil, json, sys
from driver import ROOT,TMP,APP,run
sys.path.insert(0,str(TMP/'benchdeps'))
import psutil
profiles=pathlib.Path(os.environ['LOCALAPPDATA'])/'SereinPhase3/Profiles'
tag='archive'+uuid.uuid4().hex
profile=profiles/tag
current=APP.parent/'Aurenza-Backup.exe'
old=ROOT/'dist/Phase6.1/Serein/Serein-Backup.exe'
rows=[]
def measure(app,op,*args):
    started=time.perf_counter()
    with subprocess.Popen([app,op,*args],stdout=subprocess.PIPE,stderr=subprocess.PIPE) as process:
        root=psutil.Process(process.pid)
        peak=0
        while process.poll() is None:
            try:
                used=root.memory_info().rss
                for child in root.children(recursive=True):
                    used+=child.memory_info().rss
                peak=max(peak,used)
            except psutil.NoSuchProcess:pass
            if time.perf_counter()-started>120:
                process.kill()
                raise TimeoutError(op)
            time.sleep(.015)
        out,err=process.communicate()
        if process.returncode:raise RuntimeError(err[-150:])
    rows.append(dict(version="0.7.0-rc.1" if app==current else "0.6.1",task=op,
      wallMs=round((time.perf_counter()-started)*1000),sampledPeakRSSMiB=round(peak/2**20,1)))
def digest(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').digest()
with tempfile.TemporaryDirectory(dir=TMP) as tmp:
    key=pathlib.Path(tmp)/'temporary.key'
    subprocess.run([current,'keygen',key],capture_output=True,check=True)
    profile.mkdir(parents=True)
    folders=[profile]
    try:
        with run(profile):pass
        sample=profile/'random.bin'
        with sample.open('wb') as f:
            for i in range(96):f.write(os.urandom(2**20))
        for app in ([old] if old.exists() else [])+[current]:
            restored=profiles/(tag+str(len(folders)))
            folders.append(restored)
            archive=key.parent/(restored.name+'.age')
            measure(app,'save',tag,str(key)+'.pub',archive)
            measure(app,'restore',restored.name,key,archive)
            assert digest(sample)==digest(restored/sample.name)
            print(rows[-2:],flush=True)
        (ROOT/'docs/bench/backup063.json').write_text(json.dumps({
          'workload':'One new Gecko profile with an extra 96 MiB of random bytes. One run each with other tests active. Wall time and ~15 ms process tree RSS sampling, including age. Shared pages can be counted twice.',
          'rows':rows},indent=2)+'\n')
    finally:
        for folder in folders:
            assert folder.parent==profiles and folder.name.startswith(tag)
            if folder.is_dir():shutil.rmtree(folder)

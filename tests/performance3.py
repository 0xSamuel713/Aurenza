"""Same host, fresh profiles, using the retained Phase 2 runtime if present."""
import driver,benchmark,json,statistics,os
from pathlib import Path
root=driver.ROOT
benchmark.SITES={k:v for k,v in benchmark.SITES.items() if k in ['example','wiki','news','youtube','search','watch']}
for version in ['Phase2','Phase3']:
    driver.APP=root/f'dist/{version}/Serein/runtime'
    if not (driver.APP/'firefox.exe').exists():
        print('Not installed',version);continue
    benchmark.OUT=root/'docs/bench'/version
    benchmark.OUT.mkdir(exist_ok=True)
    benchmark.measure('serein')
    rows=json.loads((benchmark.OUT/'serein.json').read_bytes())
    good=[r for r in rows if r.get('status')==200 and r.get('ms',0)>0]
    print(version,len(good),[statistics.median(r[k] for r in good) for k in ('ms','rss','cpu')],
       statistics.median(r['cpu']/r['seconds']/os.cpu_count()*100 for r in good))

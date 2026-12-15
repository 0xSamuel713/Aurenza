"""Measure discrete wallet operations. New empty profile each run. No secrets persisted in report."""
import json,statistics,time,secrets
from wallet import ROOT,run,prefs,wallet
from benchmark import sample
rows=[]
for i in range(3):
 with run(extra_prefs=prefs) as d:
    password=secrets.token_urlsafe(26)
    row={}
    start_cpu,row["startRSSMiB"]=sample(d.pid)
    for name,code in [
       ("init","await cmd('init',{password:a[0]})"),
       ("generate","await cmd('add',{type:'new',label:'temporary'})"),
       ("derive","await cmd('derive',w.selected)"),
       ("lock","w.lock()"),
       ("unlock","await cmd('unlock',{password:a[0]})")]:
        t=time.monotonic()
        wallet(d,code,password)
        row[name+"Ms"]=round(1000*(time.monotonic()-t),1)
    end_cpu,row["endRSSMiB"]=sample(d.pid)
    row["cpuSeconds"]=round(end_cpu-start_cpu,3)
    rows.append(row);print(row,flush=True)
median={k:statistics.median(r[k] for r in rows) for k in rows[0]}
print("Median",median)
(ROOT/"docs/bench/wallet4.json").write_text(json.dumps(dict(samples=rows,median=median),indent=2))

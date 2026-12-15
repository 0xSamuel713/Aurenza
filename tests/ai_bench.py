"""Gecko process tree and device snapshots. No inference, no remote services."""
from ai import ai,run,ROOT,time,json,statistics
from benchmark import sample
docs=[{"body":p.read_text("utf8"),"title":p.name} for p in (ROOT/"README.md",ROOT/"docs/phase4-report.md")]
rows=[]
for trial in range(3):
    with run(extra_prefs={"serein.ai.enabled":True}) as d:
        ai(d,"await AI.load(w);w.SereinAI.open()")
        time.sleep(.8)
        row={"start":ai(d,"return await E.hardware()")}
        start,row["startRSSMiB"]=sample(d.pid)
        t=time.perf_counter()
        hits=ai(d,"""const L=m('Local'),times=[];
           for(let i=0;i<51;i++){
             const t=w.performance.now(),r=L.retrieve(a[0],'钱包',5);
             if(r.length!==5)throw Error('no results');
             if(i)times.push(w.performance.now()-t)
           }
           return times""",docs)
        row["elapsedMs"]=round(1000*(time.perf_counter()-t),2)
        end,row["endRSSMiB"]=sample(d.pid)
        row.update(cpuSeconds=round(end-start,4),medianMs=round(statistics.median(hits),3),
                   p95Ms=round(sorted(hits)[47],3),end=ai(d,"return await E.hardware()"))
        print(row,flush=True);rows.append(row)
(ROOT/"docs/bench/ai5.json").write_text(json.dumps({"corpus":[[x["title"],len(x["body"])] for x in docs],
  "test":"TF-IDF top 5, 1 warmup + 50 iterations per fresh headless Gecko profile. Device-wide GPU snapshots.",
  "rows":rows},ensure_ascii=False,indent=2)+"\n",encoding="utf8")

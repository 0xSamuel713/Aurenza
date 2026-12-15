"""Measure only the independent local peer, not ISP speeds or remote VPN service quality."""
from tunnel import *
from benchmark import sample
import statistics
with peer() as (server,raw),run() as d:
    net(d,"await n.put(R.wireguard('benchmark',a[0]))",raw)
    start=time.perf_counter()
    net(d,"await n.connect('benchmark')")
    wait(d,"n.ready()")
    row={"handshakeObservedMs":round(1000*(time.perf_counter()-start),2)}
    cpu,row["rssStartMiB"]=sample(d.pid)
    wall=time.perf_counter()
    durations=net(d,"""let times=[];
      for(let i=0;i<31;i++){
        const start=window.performance.now();
        const r=await window.fetch('http://10.66.0.1:8088/'+i,{cache:'no-store',signal:AbortSignal.timeout(4000)});
        if(!(await r.text()).startsWith('10.66.0.2:'))throw Error("path");
        if(i)times.push(window.performance.now()-start);
      }
      return times""")
    row['batchMs']=round((time.perf_counter()-wall)*1000,2)
    cpu2,row["rssEndMiB"]=sample(d.pid)
    row.update(cpuSeconds=round(cpu2-cpu,4),medianMs=round(statistics.median(durations),3),p95Ms=round(sorted(durations)[28],3))
    row["match"]=net(d,"""const entries=Array.from({length:1000},(_,i)=>'deny h'+i+'.example.org');
      const tab=R.rules(entries.join('\\n'));const t=window.performance.now();let hits=0;
      for(let i=0;i<100000;i++)hits+=R.match(tab,'www.h'+(i%2000)+'.example.org',443);
      return {hits,ms:window.performance.now()-t}""")
    assert row['match']['hits']==50000
    time.sleep(1.2)
    row['wg']=net(d,"return {tx:n.stats.tx_bytes,rx:n.stats.rx_bytes}")
    assert row['wg']['rx']>92
    net(d,"n.release()")
    row["description"]="Real local WireGuard + Firefox process tree including tunnel. One warm-up and 30 serial HTTP requests. UI polling included in handshake time. 1000 suffix rules and 100000 lookups."
    (ROOT/'docs/bench/network063.json').write_text(json.dumps(row,indent=2)+'\n',encoding='utf8')
    print(row)

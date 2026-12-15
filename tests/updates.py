"""Opt-in real HTTPS downloads in a disposable Serein profile."""
import json,tempfile,time
from driver import run,TMP,ROOT
from network import shield
results={}
with tempfile.TemporaryDirectory(dir=TMP) as profile:
    with run(profile) as d:
        d.sock.settimeout(180)
        d.call('WebDriver:SetTimeouts',script=180000)
        start=time.monotonic()
        auto=shield(d,"""s.lists.auto=true;return s.lists.due().then(()=>{
          s.lists.auto=false;return [...s.lists.active].filter(([k,x])=>x.updated>0).map(([k])=>k)
        })""")
        print('Automatic update',auto,round(time.monotonic()-start,2))
        assert set(auto)=={'easylist','easyprivacy'}
        for key in ['easylist','easyprivacy','lowe','fanboy','base','chinese','protection']:
            start=time.monotonic()
            item=shield(d,"""return s.lists.update(arguments[0]).then(x=>({
              rules:x.count,sha256:x.sha,version:x.version,ignored:x.ignored,duplicates:x.duplicates
            }),e=>({error:String(e)}))""",key)
            item['elapsed']=round(time.monotonic()-start,2)
            results[key]=item
            print(key,item,flush=True)
            (ROOT/'docs/bench/updates.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
    with run(profile) as d:
        d.sock.settimeout(120)
        actual=shield(d,"return s.lists.ready.then(()=>Array.from(s.lists.active,([id,x])=>[id,x.sha]))")
        print('Restored',len(actual))
        for k,obj in results.items():
            assert 'error' not in obj and dict(actual).get(k)==obj['sha256'],k
        print('All caches verified after restart')

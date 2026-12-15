"""Three rotated passes, one fixed loopback page, no real accounts or browser profiles."""
from benchmark import browser,sample,Brave,ROOT
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from threading import Thread
import time,os,json,statistics
os.environ["AURENZA_LOCAL_MATRIX"]="1"
targets=['serein','firefox','chrome','brave','edge']
output=ROOT/'docs/bench/matrix-070.json'
if os.environ.get('EDGE_RETEST')=='1':
    targets=['edge']
    output=output.with_name('matrix-070-edge.json')
class Site(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        data=("<title>Local workload</title><main>"+"<p>Aurenza local measurement</p>"*600+"</main>").encode()
        self.send_response(200)
        self.send_header("Content-Type","text/html")
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(data)
def measure(d,base,row):
    cdp=isinstance(d,Brave)
    row['agent']=d.js("return navigator.userAgent")
    row['blankRSS']=sample(d.pid)[1]
    d.go(base+'0')
    for _ in range(120):
        time.sleep(.05)
        try:
            metrics=d.js("""const t=performance.getEntriesByType('navigation')[0];
            return document.title==='Local workload' && t?.loadEventEnd>0 && document.querySelectorAll('p').length===600 ? t.loadEventEnd:null""")
            if metrics:break
        except Exception:pass
    else:raise RuntimeError('First load failed')
    row['navigationMs']=round(metrics,2)
    count=1
    for n in (5,10,20,50):
        t=time.monotonic()
        for i in range(count,n):
            if cdp:d.cmd("Target.createTarget",url=base+str(i),background=True)
            else:d.chrome("window.gBrowser.addTrustedTab(arguments[0],{inBackground:true})",base+str(i))
        for _ in range(200):
            time.sleep(.15)
            if cdp:
                loaded=sum(p['title']=='Local workload' and p['url'].startswith(base) for p in d.cmd("Target.getTargets")['targetInfos'])
            else:
                loaded=d.chrome("""return Array.from(window.gBrowser.browsers).filter(b=>
                    b.currentURI.spec.startsWith(arguments[0])&&b.contentTitle==='Local workload').length""",base)
            if loaded==n:break
        else:raise RuntimeError(f'Loaded {loaded} of {n}')
        elapsed=round(time.monotonic()-t,2)
        time.sleep(1)
        cpu,ram=sample(d.pid)
        time.sleep(1)
        diff=sample(d.pid)[0]-cpu
        row[str(n)]={'rssMiB':ram,'batchSeconds':elapsed,'idleCpuSeconds':round(diff,4) if diff>=0 else None}
        count=n
if __name__=="__main__":
    rows=[]
    with ThreadingHTTPServer(('127.0.0.1',0),Site) as http:
        Thread(target=http.serve_forever,daemon=True).start()
        for r in range(3):
            for name in targets[2*r:]+targets[:2*r]:
                row=dict(browser=name,run=r+1)
                rows.append(row)
                try:
                    with browser(name) as d:measure(d,f'http://127.0.0.1:{http.server_port}/page/',row)
                except Exception as e:row['error']=str(e)[:160]
                print(name,r+1,row.get('error') or row['50'],flush=True)
                output.write_text(json.dumps(rows,indent=2)+'\n','utf8')
        http.shutdown()
    for name in targets:
        records=[x for x in rows if x['browser']==name and 'error' not in x]
        if records:print(name,len(records),[round(statistics.mean(x[k] if k in ('navigationMs','blankRSS') else x[k]['rssMiB'] for x in records),2) for k in ('navigationMs','blankRSS','5','10','20','50')])
    assert all('error' not in x for x in rows)

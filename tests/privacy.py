"""Exercise real web content on two loopback origins. No external identifiers are saved."""
from driver import run,TMP,ROOT
from sync import js,refused
from network import ThreadingHTTPServer,BaseHTTPRequestHandler,threading,time
import tempfile,json
from pathlib import Path
report={}
class Page(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type","text/html")
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        url=f'http://localhost:{self.server.server_port}'
        if self.path=='/frame':
            content='''<script>let result={};try{result.cookie=document.cookie.includes('abc123');result.local=!!localStorage.getItem('isolate')}catch{result.denied=true}parent.postMessage(result,'*')</script>'''
        elif self.path=='/start':
            content='''<script>document.cookie="id=abc123; SameSite=None; Secure";localStorage.setItem("isolate","yes")</script>'''
        else:
            content=f'''<script>window.addEventListener('message',e=>document.body.dataset.result=JSON.stringify(e.data));</script>
            <a id="next" href="{url}/next?utm_source=probe&keep=1">Next</a>
            <iframe src="{url}/frame"></iframe><canvas width=200 height=80></canvas>'''
        self.wfile.write(('<!doctype html><title>Privacy</title><body>'+content).encode())
def load(d,url):
    d.chrome("window.openTrustedLinkIn(arguments[0],'current')",url)
    time.sleep(1)
    assert d.js('return document.title')=='Privacy'
def test(server):
    base='http://127.0.0.1:'+str(server.server_port)
    origin=base.replace("127.0.0.1","localhost")
    with run() as d:
        js(d,"s.setAudit(true)")
        load(d,origin+'/start')
        print("Cookie",d.js("return document.cookie.includes('abc123')"))
        assert d.js("return document.cookie.includes('abc123') && !!localStorage.getItem('isolate')")
        for level in (1,2,3,4):
            js(d,"s.setLevel(arguments[0],707)",level)
            load(d,base+'/page'+str(level))
            r=d.js("""const ctx=document.querySelector("canvas").getContext("2d");
              ctx.fillText("Privacy check",4,20);
              return {rtc:typeof RTCPeerConnection,gl:!!document.createElement('canvas').getContext('webgl'),
                cores:navigator.hardwareConcurrency,canvas:ctx.canvas.toDataURL().length,
                timezone:new Intl.DateTimeFormat().resolvedOptions().timeZone==='UTC',
                isolation:JSON.parse(document.body.dataset.result)}""")
            print(level,r,flush=True);report[str(level)]=r
            assert not r['isolation'].get("cookie") and not r['isolation'].get("local")
            if level==3:assert r['rtc']=='undefined' and not r['gl']
        js(d,"p.permission(arguments[0],'geo','temporary',b)",base)
        assert js(d,"""const {SitePermissions:t}=ChromeUtils.importESModule("resource:///modules/SitePermissions.sys.mjs");
           return t.getAllForBrowser(b).some(x=>x.scope===t.SCOPE_TEMPORARY&&x.id==='geo')""")
        print("Temporary geolocation attached")
        from shields import click
        click(d,"#next");time.sleep(.5)
        assert d.js("return location.search")== '?keep=1'
        signals=js(d,"return {counts:s.stats.all,hasBytes:s.events.some(e=>e.bytes>0),third:s.events.some(e=>e.third),leak:JSON.stringify(s.events).includes('utm_source')}")
        print("Signals",signals,flush=True)
        report["signals"]=signals
        assert signals['hasBytes'] and signals['third'] and not signals['leak']
        assert signals['counts']['stripped']>0 and signals['counts']['cookies']>0
        js(d,"Services.prefs.setBoolPref('serein.statistics',false);s.parseRules('||localhost^$third-party',true)")
        load(d,base+'/quiet')
        assert js(d,"return s.stats.all.total") == signals['counts']['total']
        js(d,"s.setAudit(false)")
        assert js(d,"return s.events.length===0")
        js(d,"s.setLevel(1);p.dns(3,'https://127.0.0.1:1/dns-query')")
        report['dns']=js(d,"""return new Promise(resolve=>{
          const dns=Ci.nsIDNSService;
          Services.dns.asyncResolve('example.org',dns.RESOLVE_TYPE_DEFAULT,dns.RESOLVE_BYPASS_CACHE,null,{
            onLookupComplete(req,record,status){resolve({resolved:Components.isSuccessCode(status),status,mode:Services.prefs.getIntPref("network.trr.mode")})}
          },null,{})
        })""")
        print('Unreachable strict resolver result',report['dns'],flush=True)
        assert not report['dns']['resolved']
    with tempfile.TemporaryDirectory(dir=TMP) as prof:
        with run(prof,private=True) as d:
            js(d,"s.setAudit(true)")
            load(d,origin+'/start')
            assert d.js("return !!localStorage.getItem('isolate')")
            assert js(d,"return !s.events.length && !s.stats.all.total")
            refused(d,"return x.collect(['tabs'],window)")
            refused(d,"return v.create()")
        with run(prof) as d:
            assert not js(d,"return (await x.collect(['history'],window)).items.history.some(h=>h.url.includes('/start'))")
            load(d,origin+'/check')
            assert d.js("return !localStorage.getItem('isolate')&&!document.cookie.includes('abc123')")
            print('No private visit, cookie or localStorage recovered in regular profile')
    (ROOT/'docs/bench/privacy063.json').write_text(json.dumps(report,indent=2))
if __name__=="__main__":
    with ThreadingHTTPServer(('127.0.0.1',0),Page) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:test(server)
        finally:server.shutdown()

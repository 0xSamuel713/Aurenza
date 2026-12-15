"""Exercise real list entries. A local non-forwarding HTTP proxy serves every resource."""
from driver import run,time
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading,shield
import re
from driver import ROOT
def example(filename):
    text=(ROOT/'filters'/filename).read_text(encoding='utf8')
    return re.search(r'(?m)^\|\|([a-z0-9]+\.com)\^$',text)[1]
ads,tracking=example("easylist.txt"),example("easyprivacy.txt")
hits=[]
class Local(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        hits.append(self.path)
        self.send_response(200)
        self.send_header("Cache-Control","no-store")
        if self.path.startswith('/page'):
            self.send_header("Content-Type","text/html")
            body=f'<title>Subscriptions</title><script src="http://{ads}/ad.js"></script><script src="http://{tracking}/tracker.js"></script><script src="/ok.js"></script>'
            body+='<div class="ad-banner">Ad</div><div id="manual">Custom</div><div id="normal">Normal</div>'
        else:
            self.send_header("Content-Type","application/javascript")
            body="document.title+='.'"
        self.end_headers()
        self.wfile.write(body.encode())
with ThreadingHTTPServer(('127.0.0.1',0),Local) as server,run() as dr:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    port=server.server_port
    try:
        shield(dr,"""const p=Services.prefs;
            p.setBoolPref('dom.security.https_only_mode',false);
            p.setBoolPref('dom.security.https_first',false);
            p.setStringPref('network.proxy.http','127.0.0.1');
            p.setIntPref('network.proxy.http_port',arguments[0]);
            p.setIntPref('network.proxy.type',1);
            p.setBoolPref('network.proxy.failover_direct',false);
            s.parseRules('127.0.0.1###manual',true);
            s.setSite('127.0.0.1',0);""",port)
        for n in [0,1]:
            hits.clear()
            shield(dr,"""if(arguments[1])s.setSite('127.0.0.1',-1);
                window.gBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()})""",
                f'http://127.0.0.1:{port}/page{n}',n)
            for _ in range(100):
                time.sleep(.1)
                if '/ok.js' in hits and dr.js("return document.readyState")=='complete':break
            seen=[any(x.startswith('http://'+host+'/') for x in hits) for host in [ads,tracking]]
            print('Subscriptions active',bool(n),'proxy saw ad/tracker',seen,'counters',shield(dr,'return s.counts'))
            assert '/ok.js' in hits and seen==[not n,not n]
            time.sleep(.3)
            visible=dr.js('return [...document.querySelectorAll("div")].map(node=>!!node.offsetHeight)')
            print("Banner, manual element, ordinary content visibility",visible)
            assert visible==[not n,not n,True]
        assert shield(dr,'return s.counts[0]>0 && s.counts[1]>0 && !s.errors')
    finally: server.shutdown()

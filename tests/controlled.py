"""Paired, non-forwarding HTTP proxy. Records request delivery, not visual ad prevalence."""
from benchmark import browser,OUT
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading,time
import json
from urllib.parse import urlsplit
PROBES=['adnxs.com','ad.doubleclick.net','static.doubleclick.net','ads.pubmatic.com','pagead2.googlesyndication.com','ads.yahoo.com','www.google-analytics.com','sb.scorecardresearch.com','pixel.quantserve.com','connect.facebook.net']
SEEN=set()
class Proxy(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        if self.path.startswith('/matrix'):
            self.send_header('Content-Type','text/html')
            targets=PROBES+['clean.example.org']
            page='<title>HTTP controls</title>'+''.join('<script async src="http://'+h+'/'+('en_US/fbevents.js' if h=='connect.facebook.net' else 'probe.js')+'"></script>' for h in targets)
        else:
            self.send_header('Content-Type','application/javascript')
            SEEN.add(urlsplit(self.path).hostname)
            page='document.documentElement.dataset.arrived="yes";'
        self.end_headers()
        self.wfile.write(page.encode())
    def do_CONNECT(self):
        self.send_error(403)
if __name__=='__main__':
    results={}
    with ThreadingHTTPServer(('127.0.0.1',0),Proxy) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            for name in ['firefox','ubo','brave','serein']:
                with browser(name,server.server_port) as d:
                    if name!='brave':
                        # Apply after Serein has restored its normal privacy level.
                        # This non-forwarding fixture serves HTTP only.
                        assert d.chrome("""const p=Services.prefs;
                          p.setBoolPref('dom.security.https_only_mode',false);
                          p.setBoolPref('dom.security.https_first',false);
                          p.setStringPref('network.proxy.ssl','127.0.0.1');
                          p.setIntPref('network.proxy.ssl_port',arguments[0]);
                          return !p.getBoolPref('dom.security.https_only_mode')&&
                            p.getIntPref('network.proxy.http_port')===arguments[0]""",server.server_port)
                    SEEN.clear()
                    d.go('http://127.0.0.1:'+str(server.server_port)+'/matrix')
                    time.sleep(4)
                    result={'control':"clean.example.org" in SEEN,'absent':[h for h in PROBES if h not in SEEN],
                          'delivered':[h for h in PROBES if h in SEEN]}
                    if name=='serein':result['counts']=d.chrome('return ChromeUtils.importESModule("resource:///modules/Serein.sys.mjs").Shield.counts')
                    print(name,result,flush=True)
                    assert result['control'], (name,'clean control missing')
                    results[name]=result
                    (OUT/'controlled063.json').write_text(json.dumps(results,indent=2))
        finally:server.shutdown()

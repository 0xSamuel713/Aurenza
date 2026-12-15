"""Real browser traffic during a tunnel transition. No external AI or accounts."""
from tunnel import *
from wallet import wallet,anvil,prefs,secrets
from network import BaseHTTPRequestHandler,ThreadingHTTPServer
hits=[]
class Local(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        hits.append(self.path)
        self.send_response(503 if self.path.startswith('/v1') else 200)
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(b'local')
def main():
 with ThreadingHTTPServer(("127.0.0.1",0),Local) as sink,peer() as (wg,raw),anvil() as (rpc,_),run(extra_prefs={**prefs,"serein.ai.enabled":True,"network.dns.localDomains":"canary.test","dom.security.https_first":False}) as d:
    threading.Thread(target=sink.serve_forever,daemon=True).start()
    try:
        url='http://canary.test:'+str(sink.server_port)
        loop='http://127.0.0.1:'+str(sink.server_port)
        wallet(d,"await cmd('init',{password:a[0]})",secrets.token_urlsafe(24))
        net(d,"p.setBoolPref('dom.security.https_only_mode',false);await n.put(R.wireguard('lab',a[0]));await n.save(x=>x.retry=true)",raw)
        assert get(d,url+'/baseline')=='local'
        assert net(d,"const connecting=n.connect('lab');await Promise.resolve();const route=n.path('canary.test',false);await connecting;return route===1")
        assert not get(d,url+'/pre')
        wait(d,"n.ready()")
        assert not get(d,url+'/during')
        assert wallet(d,"return (await n.connect(a[0])).chain",rpc)==31337
        assert net(d,"""const {AI}=ChromeUtils.importESModule('resource:///modules/Assistant.sys.mjs');
        const {defaults}=ChromeUtils.importESModule('resource:///modules/Providers.sys.mjs');
        await AI.load(window);
        try{await AI.models(window,{...defaults,endpoint:a[0]+'/v1',provider:'studio'},true);return false}
        catch(e){return e.message.includes('503')}""",loop)
        assert hits==['/baseline','/v1/models'],hits
        print("No direct canary before/during handshake. Loopback chain 31337 and AI transport reached intended endpoints",flush=True)
        net(d,"await n.proc.kill()")
        wait(d,"!n.ready()")
        assert not get(d,url+'/crash')
        wait(d,"n.ready()",14)
        assert get(d,'http://10.66.0.1:8088/recovered').startswith("10.66.0.2:")
        assert not get(d,url+'/reconnect')
        assert hits==['/baseline','/v1/models'],hits
        net(d,"n.release()")
        assert get(d,url+'/recovery')=='local'
        print("Helper crash, reconnect and deliberate release verified by independent origin")
    finally:sink.shutdown()
if __name__=="__main__":main()

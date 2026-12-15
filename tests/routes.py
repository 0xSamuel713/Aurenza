"""Two independent loopback servers prove proxy, direct and deny decisions."""
from tunnel import *
from network import BaseHTTPRequestHandler,ThreadingHTTPServer
from peer import ui
hits=[]
class Server(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        hits.append((self.server.role,self.path))
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(self.server.role.encode())
@contextmanager
def setup(role):
    s=ThreadingHTTPServer(('127.0.0.1',0),Server);s.role=role
    threading.Thread(target=s.serve_forever,daemon=True).start()
    try:yield s
    finally:s.shutdown();s.server_close()
def config(d,mode=1,filters="",split="all",sites="",local=True):
    net(d,"await n.settings(a[0])",dict(mode=mode,filters=filters,split=split,sites=sites,local=local,retry=False))
def check():
 with setup('proxy') as proxy,setup('direct') as origin,run(extra_prefs={"network.dns.localDomains":"canary.test,other.test","dom.security.https_first":False}) as d:
    net(d,"p.setBoolPref('dom.security.https_only_mode',false);window.document.getElementById('serein-network-button').doCommand()")
    wait(d,"d?.getElementById('state')?.textContent")
    ui(d,"""el('type').value='http';el('type').onchange();el('name').value='lab';
         el('host').value='127.0.0.1';el('port').value=arguments[0];el('saveProxy').click()""",proxy.server_port)
    wait(d,"n.db.profiles.length===1")
    originURL='http://127.0.0.1:'+str(origin.server_port)
    url='http://canary.test:'+str(origin.server_port)
    other=url.replace('canary','other')
    net(d,"n.audit=true")
    assert get(d,url+'/ok')=='direct',hits
    for rule in ['deny canary.test','deny :'+str(origin.server_port),'allow canary.test\ndeny canary.test']:
        config(d,filters=rule)
        assert not get(d,url+'/not-sent'),hits
    config(d,mode=3,filters='allow canary.test')
    assert get(d,url+'/pass?token=private')=='direct'
    assert not get(d,other+'/not-sent')
    assert net(d,"return n.events.some(e=>e.code===2)&&!JSON.stringify(n.events).includes('private')"),net(d,"return n.events.slice(0,4)")
    config(d,filters="deny 127.0.0.1")
    assert not get(d,originURL+'/not-sent')
    config(d)
    net(d,"n.ban('canary.test')")
    assert not get(d,url+'/not-sent')
    net(d,"n.temporary.clear()")
    assert all('not-sent' not in path for role,path in hits)
    print('Firewall, precedence, monitor redaction, temporary and port rules passed',flush=True)
    for split,expected in [('include','proxy'),('exclude','direct'),('all','proxy')]:
        config(d,split=split,sites='canary.test')
        net(d,"await n.connect('lab')")
        assert get(d,url+'/'+split)==expected,(hits,net(d,"return n.events.slice(0,2)"))
        assert get(d,other+'/'+split)==('direct' if split=='include' else 'proxy'),hits
        assert get(d,originURL+'/ai')=='direct'
        assert net(d,"return n.path('canary.test',true)===4")
        net(d,"n.release()")
    print('HTTP proxy, split include/exclude, loopback and private routing passed',flush=True)
    config(d,local=False)
    net(d,"await n.connect('lab')")
    assert not get(d,originURL+'/not-sent')
    proxy.shutdown();proxy.server_close()
    assert not get(d,url+'/not-sent')
    net(d,"n.disconnect()")
    assert not get(d,url+'/not-sent')
    assert all('not-sent' not in path for _,path in hits)
    net(d,"n.release()")
    assert get(d,url+'/recover')=='direct'
    ui(d,"W.switchPage('dns');el('clearDNS').click()")
    wait(d,"d.getElementById('message').textContent.includes('已清除')")
    print("Proxy loss, no direct request, lock, recovery and DNS clear passed",flush=True)
    # New privacy choices made under a temporary lock survive its release.
    def privacy(level,mask=707):
        return net(d,"""const {Shield:s}=ChromeUtils.importESModule('resource:///modules/Serein.sys.mjs');
            s.setLevel(a[0],a[1]);return p.getBoolPref("media.peerconnection.enabled")""",level,mask)
    def after():
        return net(d,"n.release();return p.getBoolPref('media.peerconnection.enabled')")
    assert privacy(1)
    net(d,"await n.connect('lab')")
    assert not privacy(3)
    assert not after(),"Release overrode Maximum and re-enabled WebRTC"
    net(d,"await n.connect('lab')")
    assert not privacy(1)
    assert after(),"Release did not honor new Standard settings"
    net(d,"await n.connect('lab')")
    assert not privacy(4,16) and not after()
    print("WebRTC remained off under lock and followed the latest privacy policy after release")
    origin.shutdown()
if __name__=='__main__':check()

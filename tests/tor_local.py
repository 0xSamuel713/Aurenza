"""The Tor daemon must remain at DisableNetwork=1 throughout this test."""
from tunnel import *
from network import BaseHTTPRequestHandler,ThreadingHTTPServer
hits=[]
class Sink(BaseHTTPRequestHandler):
    def do_GET(self):
        hits.append(True);self.send_error(403)
with tempfile.TemporaryDirectory(dir=TMP,prefix="隔离会话",ignore_cleanup_errors=True) as folder, ThreadingHTTPServer(("127.0.0.1",0),Sink) as http:
    threading.Thread(target=http.serve_forever,daemon=True).start()
    try:
        with run(folder,private=True,extra_prefs={"serein.tor":True,"serein.isolated":True,"serein.net.armed":True,
            "network.proxy.allow_hijacking_localhost":True,"network.proxy.type":1,"network.proxy.socks":"127.0.0.1",
            "network.proxy.socks_port":1,"network.proxy.failover_direct":False,"serein.level":3}) as d:
            wait(d,"!!n.torData",14)
            assert net(d,"return n.tor&&!n.torData.enabled&&!n.torData.established&&!n.ready()&&n.armed")
            assert net(d,"return !p.getBoolPref('media.peerconnection.enabled')&&!p.getBoolPref('network.http.http3.enable')&&!window.SereinAI")
            assert net(d,"return n.path('127.0.0.1',true)===1&&n.path('example.onion',true)===1")
            url='http://127.0.0.1:'+str(http.server_port)+'/must-not-arrive'
            assert not get(d,url,2000) and not hits
            assert net(d,"return !d.getElementById('torSession').hidden&&d.getElementById('content').hidden")
            print("Independent Tor daemon, authenticated control, networking disabled, no loopback bypass",flush=True)
            net(d,"await n.proc.kill()")
            wait(d,"!n.torData")
            assert not get(d,url,2000) and not hits
            assert net(d,"try{n.release();return false}catch{return n.armed}")
            print("Controller crash kept isolated browser locked; no public Tor circuit requested")
    finally:http.shutdown()

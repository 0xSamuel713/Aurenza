"""Disposable browser + independent real WireGuard peer. No external services."""
import json,time,os,tempfile,subprocess,threading
from pathlib import Path
from driver import TMP,ROOT,run
from contextlib import contextmanager
def net(d,code,*args):
    result=d.chrome("""const {Net:n}=ChromeUtils.importESModule("resource:///modules/NetGuard.sys.mjs");
    const R=ChromeUtils.importESModule("resource:///modules/Routes.sys.mjs"),p=Services.prefs,a=arguments;
    return (async()=>{await n.loading;"""+code+"""})().catch(e=>({error:e.message,trace:e.stack?.slice(0,180)}))""",*args)
    if isinstance(result,dict) and result.get('error'):raise ValueError(result)
    return result
def wait(d,expr,timeout=10):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        if net(d,"return "+expr):return
        time.sleep(.1)
    raise AssertionError((expr,net(d,"return [n.status,n.stats,!!n.proc,n.loaded]")))
@contextmanager
def peer():
    proc=subprocess.Popen([TMP/'peer.exe','-test.run=^TestPeer$'],env=dict(os.environ,SEREIN_WG_TEST='local'),stdin=subprocess.PIPE,stdout=subprocess.PIPE)
    try:
        row=json.loads(proc.stdout.readline())
        yield proc,('[Interface]\nAddress=10.66.0.2/32, fd00:66::2/128\nDNS=10.66.0.1\nPrivateKey='+row['private']+
            '\n[Peer]\nPublicKey='+row['public']+'\nEndpoint='+row['endpoint']+'\nAllowedIPs=0.0.0.0/0, ::/0\nPersistentKeepalive=15\n')
    finally:
        proc.stdin.close()
        try:proc.wait(4)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()
def get(d,url,timeout=4500):
    return net(d,"""try{const r=await window.fetch(a[0],{signal:AbortSignal.timeout(a[1]),cache:'no-store',redirect:'error'});
        return (await r.text()).slice(0,90)}catch(e){return ''}""",url,timeout)
def test():
    with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as tmp,peer() as (wg,raw):
        with run(tmp,extra_prefs={'dom.security.https_only_mode':False,'dom.security.https_first':False,'network.captive-portal-service.enabled':False}) as d:
            assert net(d,"return n.loaded&&!!window.document.getElementById('serein-network-button')")
            net(d,"p.setBoolPref('dom.security.https_only_mode',false);await n.put(R.wireguard('lab',a[0]));n.audit=true",raw)
            path=Path(tmp)/'serein-network/routes.json'
            assert raw.split('PrivateKey=')[1].splitlines()[0].encode() not in path.read_bytes()
            before=net(d,"return [p.getIntPref('network.proxy.type'),p.getBoolPref('media.peerconnection.enabled'),p.getIntPref('network.trr.mode')]")
            assert net(d,"const promise=n.connect('lab');await promise;return n.path('tunnel.test',false)") in [1,3]
            wait(d,"n.ready()")
            print('Handshake',net(d,"return [n.stats,n.path('tunnel.test',false)]"),flush=True)
            for host,expected in [('10.66.0.1','10.66.0.2:'),('[fd00:66::1]','[fd00:66::2]:'),('tunnel.test','10.66.0.2:')]:
                text=get(d,'http://'+host+':8088/')
                assert text.startswith(expected),(host,text,net(d,"return [n.status,n.events.filter(e=>e.host.includes(\'tunnel\')).slice(0,2),n.stats]"))
                print('Origin received',host,text,flush=True)
            assert not net(d,"return p.getBoolPref('media.peerconnection.enabled')||p.getBoolPref('network.http.http3.enable')")
            net(d,"await n.proc.kill()")
            wait(d,"!n.ready()")
            assert not get(d,"http://tunnel.test:8088/")
            assert net(d,"return n.armed&&n.path('tunnel.test',false)===1")
            print("Fail-closed after helper termination",flush=True)
            net(d,"await n.connect('lab')")
            wait(d,"n.ready()")
            assert get(d,'http://10.66.0.1:8088/').startswith("10.66.0.2:")
            wg.kill();wg.wait()
            assert not get(d,'http://10.66.0.1:8088/',1300)
            net(d,"n.disconnect()")
            print("Reconnection and peer loss passed",flush=True)
        with run(tmp,extra_prefs={'dom.security.https_only_mode':False,'dom.security.https_first':False,'network.captive-portal-service.enabled':False}) as d:
            assert net(d,"return n.armed&&n.path('example.org',false)===1&&n.db.profiles[0].name==='lab'")
            assert net(d,"n.release();return [p.getIntPref('network.proxy.type'),p.getBoolPref('media.peerconnection.enabled'),p.getIntPref('network.trr.mode')]")==before
            print("Persistent lock and explicit profile recovery passed")
if __name__=='__main__':test()

"""Only two loopback origins, no private material in the page."""
from wallet import wallet,run,prefs,secrets
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading
from peer import accept
import time
class Page(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
    self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers()
    self.wfile.write(b'''<!doctype html><button id="connect">Connect</button><script>
    window.addEventListener("eip6963:announceProvider",e=>document.body.dataset.wallet=e.detail.info.name);
    document.querySelector("button").onclick=()=>ethereum.request({method:"eth_requestAccounts"}).then(
     a=>document.body.dataset.count=a.length,e=>document.body.dataset.failure=e.code);
    </script>''')
def go(d,url):
 d.chrome("window.openTrustedLinkIn(arguments[0],'current')",url)
 time.sleep(.8)
def request(d,method):
 return d.js("""return window.wrappedJSObject.ethereum.request({method:arguments[0]}).then(a=>a.length,e=>e.code)""",method)
def main(d,urls):
 go(d,urls[0]);assert d.js("return !window.wrappedJSObject.ethereum")
 wallet(d,"""for(const k of ['enabled','wallet','provider'])Services.prefs.setBoolPref('serein.web3.'+k,true);
    await cmd('init',{password:a[0]});await cmd('add',{type:'new',label:'temp'})""",secrets.token_urlsafe(24))
 go(d,urls[0])
 print('provider',d.js("return [typeof window.wrappedJSObject.ethereum,document.body.dataset.wallet,window.isSecureContext,typeof navigator.hid,typeof navigator.usb]"),flush=True)
 assert d.js("return document.body.dataset.wallet==='Aurenza Local'")
 assert request(d,"eth_accounts")==0
 assert request(d,"eth_requestAccounts")==4001
 for method in ['personal_sign','eth_sendTransaction','eth_signTypedData_v4','eth_sign','wallet_getPrivateKey']:
    assert request(d,method)==4200
 item=d.call("WebDriver:FindElement",using="css selector",value="#connect")
 d.call("WebDriver:ElementClick",id=next(iter(item.values())))
 time.sleep(.3)
 accept(d,"允许此来源")
 time.sleep(.3)
 assert request(d,"eth_accounts")==1
 go(d,urls[1]);assert request(d,"eth_accounts")==0
 go(d,urls[0]);assert request(d,"eth_accounts")==1
 wallet(d,"w.revoke([...w.grants.keys()][0])")
 assert request(d,"eth_accounts")==0
 for url in urls:
    go(d,url)
    item=d.call("WebDriver:FindElement",using="css selector",value="#connect")
    d.call("WebDriver:ElementClick",id=next(iter(item.values())))
    time.sleep(.3);accept(d,"允许此来源");time.sleep(.3)
    assert request(d,"eth_accounts")==1
 assert wallet(d,"return w.grants.size===2")
 wallet(d,"w.revokeAll()")
 for url in urls:
    go(d,url);assert request(d,"eth_accounts")==0
 print("Bulk revoke removed both real origin grants",flush=True)
 wallet(d,"Services.prefs.setBoolPref('serein.web3.enabled',false)")
 time.sleep(.4)
 assert d.js("return !window.wrappedJSObject.ethereum")
 go(d,urls[1]);assert d.js("return !window.wrappedJSObject.ethereum")
 print("Provider approval, two origins, unsupported signing, revoke and disable passed")
if __name__=="__main__":
 with ThreadingHTTPServer(('127.0.0.1',0),Page) as a,ThreadingHTTPServer(('127.0.0.1',0),Page) as b,run() as d:
    for s in [a,b]:threading.Thread(target=s.serve_forever,daemon=True).start()
    try:main(d,['http://127.0.0.1:'+str(s.server_port)+'/' for s in [a,b]])
    finally:a.shutdown();b.shutdown()

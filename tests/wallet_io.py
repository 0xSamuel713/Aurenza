"""Verify a real file by CID through a loopback HTTP gateway. No IPFS peer claims."""
import base64,hashlib,time,sys
from wallet import run,prefs,wallet,secrets,reject,ROOT
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading
block=(ROOT/'src/ui/mark.svg').read_bytes()
cid='b'+base64.b32encode(bytes([1,0x55,18,32])+hashlib.sha256(block).digest()).decode().lower().rstrip('=')
class Gateway(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
    assert self.path=='/ipfs/'+cid+'?format=raw'
    self.send_response(200);self.send_header('Content-Type','application/vnd.ipld.raw');self.end_headers()
    self.wfile.write(block if not self.server.corrupt else block+b'!')
with ThreadingHTTPServer(('127.0.0.1',0),Gateway) as server,run(extra_prefs=prefs) as d:
 threading.Thread(target=server.serve_forever,daemon=True).start()
 try:
    wallet(d,"await cmd('init',{password:a[0]})",secrets.token_urlsafe(24))
    gateway='http://127.0.0.1:'+str(server.server_port)
    server.corrupt=False
    assert wallet(d,'return n.ipfs(a[0],a[1])',cid,gateway)==block.decode()
    server.corrupt=True
    reject(d,'return n.ipfs(a[0],a[1])',cid,gateway)
    print('IPFS raw CID verified and altered block rejected')
    if '--online' in sys.argv:
        data=wallet(d,"return n.market('myr')")
        assert any(v["id"]=="ethereum" and v["rate"]>0 and v["time"]>0 for v in data)
        print('CoinGecko MYR rates received',len(data),'source timestamp',max(v["time"] for v in data))
 finally:server.shutdown()

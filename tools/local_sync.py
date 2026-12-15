"""Loopback-only opaque PUT/GET store for development. No account or discovery."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import re,tempfile,os,secrets
from pathlib import Path
class Store(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def target(self):
        if not re.fullmatch(r'/[a-zA-Z0-9_-]{43}-[a-zA-Z0-9_-]{43}\.box',self.path) or self.headers.get('Origin') not in (None,'null','chrome://serein'):
            self.send_error(403)
            return
        return self.server.root/self.path[1:]
    def do_PUT(self):
        p=self.target()
        if not p:return
        size=int(self.headers.get('Content-Length','0'))
        if not 0<size<=17000000:return self.send_error(413)
        body=self.rfile.read(size)
        if len(body)!=size:return self.send_error(400)
        tmp=p.with_suffix('.'+secrets.token_hex(8))
        tmp.write_bytes(body)
        os.replace(tmp,p)
        self.send_response(201)
        self.end_headers()
    def do_GET(self):
        p=self.target()
        if not p:return
        if not p.exists():return self.send_error(404)
        body=p.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type','application/octet-stream')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(body)
def local(path,port=0):
    instance=ThreadingHTTPServer(('127.0.0.1',port),Store)
    instance.root=Path(path)
    return instance
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp,local(tmp,8765) as server:
        print('Temporary loopback endpoint http://127.0.0.1:8765/ · files removed on exit')
        try:server.serve_forever()
        except KeyboardInterrupt:pass

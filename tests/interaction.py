"""Normal form POST, cookie round trip and exact downloaded bytes on loopback."""
import hashlib,tempfile
from pathlib import Path
from driver import run,TMP,ROOT
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading,time,shield
from shields import click
payload=(ROOT/'LICENSE').read_bytes()
class Page(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_POST(self):
        assert self.path=='/submit'
        assert self.rfile.read(int(self.headers['Content-Length']))==b'choice=save'
        self.send_response(303)
        self.send_header('Set-Cookie','session=local; SameSite=Lax; HttpOnly')
        self.send_header('Location','/result')
        self.end_headers()
    def do_GET(self):
        self.send_response(200)
        if self.path=='/file':
            data=payload
            self.send_header("Content-Type","application/octet-stream")
            self.send_header("Content-Disposition",'attachment; filename="Serein-license.txt"')
        else:
            self.send_header('Content-Type','text/html')
            if self.path=='/result':
                assert 'session=local' in self.headers.get('Cookie','')
                data=b'<a download id="get" href="/file">Download</a>'
            else:
                data=b'<form method="post" action="/submit"><button id="submit" name="choice" value="save">Save</button></form>'
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
with tempfile.TemporaryDirectory(dir=TMP) as path,ThreadingHTTPServer(('127.0.0.1',0),Page) as server,run(extra_prefs={
    'browser.download.dir':path,'browser.download.folderList':2,'browser.download.useDownloadDir':True,
    'browser.download.always_ask_before_handling_new_types':False}) as d:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        shield(d,"s.configure('',2)")
        d.chrome("window.openTrustedLinkIn(arguments[0],'current')",f'http://127.0.0.1:{server.server_port}/')
        time.sleep(.9)
        click(d,'#submit')
        click(d,'#get')
        file=Path(path)/'Serein-license.txt'
        for _ in range(80):
            if file.is_file() and file.stat().st_size==len(payload):break
            time.sleep(.15)
        assert file.read_bytes()==payload
        print('Form POST, cookie, 303 and download verified',hashlib.sha256(payload).hexdigest())
    finally:server.shutdown()

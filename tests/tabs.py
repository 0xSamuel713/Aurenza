"""Parallel loads, redirects and Gecko parameter stripping on a real loopback server."""
from driver import run
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading,time,shield
hits=[]
class Serve(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        hits.append(self.path)
        port=self.server.server_port
        if self.path=='/redirect':
            self.send_response(302)
            self.send_header('Location',f'http://localhost:{port}/ad-landing?test=1')
            self.end_headers()
            return
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        if self.path.startswith('/tab'):
            self.send_header('Content-Type','text/html')
            body=f'''<title>Tab</title><script src="/clean.js"></script>
              <script src="/paid.js"></script><a id="out" href="http://localhost:{port}/landing?utm_source=news&keep=1&fbclid=abc">link</a>
              <button id="popup" onclick="window.open('http://localhost:{port}/adpopup')">Open</button>'''
        else:
            self.send_header('Content-Type','text/javascript' if '.js' in self.path else 'text/html')
            body='document.title="ok"'
        self.end_headers()
        self.wfile.write(body.encode())
with ThreadingHTTPServer(('127.0.0.1',0),Serve) as server,run() as d:
    from shields import click
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        url=f'http://127.0.0.1:{server.server_port}'
        shield(d,"s.parseRules('/paid.js$script',true);s.setAudit(true)")
        d.chrome("""for(let i=0;i<8;i++)window.gBrowser.addTrustedTab(arguments[0]+'/tab'+i);
                    window.openTrustedLinkIn(arguments[0]+'/tab-main','current')""",url)
        for _ in range(100):
            time.sleep(.15)
            if hits.count('/clean.js')>=9:break
        time.sleep(1)
        print('Tabs',len(d.call('WebDriver:GetWindowHandles')),hits)
        assert hits.count('/clean.js')==9 and '/paid.js' not in hits
        assert shield(d,'return s.stats.all.scripts>=9 && !s.errors')
        shield(d,"s.parseRules('/adpopup$popup,third-party',true)")
        current=d.call('WebDriver:GetWindowHandle')
        click(d,'#popup')
        time.sleep(.7)
        d.call("WebDriver:SwitchToWindow",handle=current)
        print("Popup",hits[-2:],shield(d,"return s.events.slice(0,2)"))
        assert '/adpopup' not in hits and shield(d,"return s.events.some(e=>e.source==='自定义弹窗')")
        click(d,'#out')
        time.sleep(.6)
        print("Landing",[x for x in hits if x.startswith('/landing')])
        assert '/landing?keep=1' in hits
        shield(d,"s.configure('',2);return s.lists.update('local',new TextEncoder().encode('/ad-landing$document')).then(x=>x.count)")
        d.chrome("window.openTrustedLinkIn(arguments[0]+'/redirect','current')",url)
        time.sleep(1)
        print("Redirect",hits[-4:],shield(d,'return s.events.slice(0,4)'))
        assert '/redirect' in hits and not any(x.startswith('/ad-landing') for x in hits)
    finally:server.shutdown()

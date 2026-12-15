"""Local HTTP oracle. A successful block must leave no entry in the server log."""
from driver import run, TMP
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import threading,time,tempfile
from pathlib import Path
hits=[]
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        hits.append(self.path)
        self.send_response(200)
        self.send_header("Cache-Control","no-store")
        if self.path.startswith('/page'):
            self.send_header("Content-Type","text/html")
            self.send_header("Set-Cookie","sample=local; SameSite=Lax")
            page=f'<title>Local</title><script src="/good.js"></script><script src="http://localhost:{self.server.server_port}/test.js?token=not-audit"></script>'
        else:
            self.send_header("Content-Type","application/javascript")
            page="document.title+=' ok'"
        self.end_headers()
        self.wfile.write(page.encode())
    def log_message(self,*args): pass

def shield(dr,code,*args):
    return dr.chrome("const {Shield:s}=ChromeUtils.importESModule('resource:///modules/Serein.sys.mjs'); "+code,*args)
def load(dr,server,n,blocked):
    hits.clear()
    dr.chrome("window.gBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{server.server_port}/page{n}')
    for _ in range(100):
        time.sleep(.08)
        if '/good.js' in hits and dr.js("return document.readyState")=="complete": break
    print('GET',hits,'state',shield(dr,'return [s.counts,s.errors,s.events.slice(0,4)]'))
    assert '/good.js' in hits
    assert any(p.startswith('/test.js') for p in hits)==(not blocked)
    assert dr.js("return document.title")==('Local ok' if blocked else 'Local ok ok')
    assert not shield(dr,'return !!s.errors')
def exercise(server):
    with tempfile.TemporaryDirectory(dir=TMP) as profile:
        with run(profile) as dr:
            assert shield(dr,'return s.active && s.size>90000 && !Services.prefs.getBoolPref("datareporting.healthreport.uploadEnabled")')
            load(dr,server,0,False)
            shield(dr,'s.setAudit(true);s.parseRules("||localhost^$third-party",true)')
            load(dr,server,1,True)
            assert shield(dr,'return s.counts[2]>0 && s.events.some(e=>e.host==="localhost" && e.reason===3) && !JSON.stringify(s.events).includes("token")')
            shield(dr,'s.setSite("127.0.0.1",0)')
            load(dr,server,2,False)
            shield(dr,'s.setSite("127.0.0.1",-1);s.parseRules("||localhost^\\n@@||localhost^",true)')
            load(dr,server,3,False)
            shield(dr,'s.parseRules("",true);s.setLevel(3);s.setAudit(false)')
            load(dr,server,4,True)
            assert shield(dr,'return !s.events.length && s.counts[3]>0')
            shield(dr,'s.setLevel(1);s.parseRules("||localhost^",true)')
            before=shield(dr,'return s.counts[2]')
            dr.chrome('window.gBrowser.loadURI(Services.io.newURI("chrome://serein/content/home.html"),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()})')
            time.sleep(.55)
        with run(profile,private=True) as dr:
            assert dr.chrome('return window.PrivateBrowsingUtils.isWindowPrivate(window) && b.browsingContext.usePrivateBrowsing')
            shield(dr,'s.setAudit(true)')
            load(dr,server,5,True)
            assert shield(dr,'return s.events.length===0 && s.counts[2]===arguments[0]',before)
            shield(dr,"window.document.getElementById('serein-shields').click()")
            time.sleep(.3)
            shield(dr,"window.document.getElementById('serein-switch').click();window.document.getElementById('serein-mode2').click()")
            assert shield(dr,"""return !s.settings('127.0.0.1',true).enabled && s.settings('127.0.0.1',true).mode===2 &&
                s.settings('127.0.0.1').enabled && s.settings('127.0.0.1').mode===1 &&
                !Services.prefs.getStringPref('serein.sites','').includes('127.0.0.1') &&
                !Services.prefs.getStringPref('serein.profiles','').includes('127.0.0.1')""")
            load(dr,server,'private',False)
            dr.chrome("window.openTrustedLinkIn('chrome://serein/content/home.html#audit','current')")
            time.sleep(.8)
            assert dr.chrome("""return !d.getElementById('privateTitle').hidden && d.getElementById('dashboard').hidden &&
              d.getElementById('audit').hidden && !d.getElementById('rules').value""")
            print("Private panel changes temporary, regular profile unchanged")
        assert f'user_pref("serein.manual", {before});' in (Path(profile)/'prefs.js').read_text(encoding='utf-8')
        with run(profile) as dr:
            print("After private exit",shield(dr,"return [s.counts,s.rules,s.audit]"))
            assert shield(dr,'return s.counts[2]===arguments[0] && !s.audit && s.rules==="||localhost^"',before)
            load(dr,server,6,True)
            shield(dr,'s.clear()')
            assert shield(dr,'return !s.counts.some(Boolean)')
if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try: exercise(server)
        finally: server.shutdown()
    print('Network, persistence and private-mode checks passed')


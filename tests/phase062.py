"""Gecko feature regressions. Isolated storage, local responses only."""
import secrets,time,tempfile,threading
from pathlib import Path
from driver import run,TMP
from network import BaseHTTPRequestHandler,ThreadingHTTPServer
from peer import ui,wait
from tunnel import net,get
from sync import js,refused

class Page(BaseHTTPRequestHandler):
    hits=[]
    def log_message(self,*args):pass
    def do_GET(self):
        Page.hits.append(self.path)
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        script=self.path.startswith('/script.js')
        self.send_header('Content-Type','application/javascript' if script else 'text/html')
        self.send_header('Content-Security-Policy',"img-src 'none'")
        self.end_headers()
        if script:self.wfile.write(b"document.body.dataset.loaded='yes'")
        else:
            self.wfile.write(b"""<!doctype html><title>Policy</title><body>control
            <script>document.body.dataset.inline='yes'</script><script src='/script.js'></script>
            <img src='/denied.png'><button onclick="document.body.dataset.clicked='yes'">go</button>""")
            if self.path.startswith('/parent'):self.wfile.write(b"<iframe src='/child'></iframe>")

def visit(d,base,allowed):
    Page.hits.clear()
    d.nav(base+'/parent')
    assert d.js("return document.title")=='Policy'
    observed=d.js("""document.querySelector('button').click();
        const attr=doc=>['inline','loaded','clicked'].map(k=>doc.body.dataset[k]==='yes');
        return [attr(document),attr(document.querySelector('iframe').contentDocument)]""")
    assert observed==[[allowed]*3,[allowed,allowed,False]],(observed,Page.hits)
    assert ('/script.js' in Page.hits)==allowed and '/denied.png' not in Page.hits

def routes(d):
    assert net(d,r"""const t=R.rules('deny 192.0.2.0/24\nallow 192.0.2.64/26\ndeny 2001:db8::/32\nallow 2001:db8:1::/48\nallow ::1/128');
      return ['192.0.2.0','192.0.2.63','192.0.2.64','192.0.2.127','192.0.2.128','192.0.3.0',
      '2001:db8::1','2001:db8:1::fa','2001:db9::','::1','example.org'].map(h=>R.match(t,h,80))""")==[1,1,3,3,1,0,1,3,0,2,0]
    assert net(d,"""return ['deny 10.0.0.9/8','deny 127.0.0.0/33','route example.org','deny a.b/1',
        'allow ::1/129','allow 1.0.0.0/-1'].every(x=>{try{R.rules(x);return false}catch{return true}})""")
    assert net(d,"return R.match(R.rules('::/0',true),'2001:db8:1::1',443)===2 && R.match(R.rules('0.0.0.0/0',true),'192.0.2.4',443)===2")
    print("IPv4 and IPv6 prefix boundaries, overlaps, /0, /128, split and syntax validation passed",flush=True)
def shortcuts(root,url):
    with run(root) as d:
        assert ui(d,"return !el('quick').hidden&&!el('quickLinks').childElementCount")
        ui(d,"""el('manageQuick').click();el('quickLabel').value='Control';el('quickURL').value=arguments[0];el('quickForm').requestSubmit()""",url)
        wait(d,"el('quickLinks').childElementCount===1")
        ui(d,"el('quickRows').querySelector('button').click();el('quickLabel').value='Saved';el('quickForm').requestSubmit()")
        wait(d,"el('quickLinks').textContent==='Saved'")
        ui(d,"el('quickLabel').value='Blocked';el('quickURL').value='javascript:alert(1)';el('quickForm').requestSubmit()")
        assert ui(d,"return el('quickLinks').childElementCount===1")
    with run(root,private=True) as d:
        d.chrome("window.openTrustedLinkIn('chrome://serein/content/home.html','current')")
        wait(d,"el('privateTitle')&&!el('privateTitle').hidden")
        assert ui(d,"return el('quick').hidden&&!el('quickLinks').textContent")
    with run(root) as d:
        assert ui(d,"return el('quickLinks').textContent==='Saved'")
        ui(d,"el('quickLinks').firstElementChild.click()")
        for _ in range(60):
            if d.js("return document.title==='Policy'"):break
            time.sleep(.1)
        assert d.js("return location.href")==url
        d.chrome("window.openTrustedLinkIn('chrome://serein/content/home.html','current')")
        wait(d,"el('quickRows')?.childElementCount===1")
        ui(d,"el('quickRows').firstElementChild.lastElementChild.click()")
        wait(d,"!el('quickLinks').childElementCount")
        print("Shortcuts, rename, rejection, private mode, restart, navigation and removal passed",flush=True)

def folders(root):
    from ai import ai
    docs=root/"本地笔记";docs.mkdir()
    (docs/'selected.md').write_text("DawnSignal means local search.\npassword: REDACTION_SENTINEL",encoding="utf8")
    (docs/'copy.txt').write_bytes((docs/'selected.md').read_bytes())
    (docs/'skip.txt').write_text("PRIVATE_DO_NOT_INDEX")
    (docs/'private.key').write_text("DISALLOWED_EXTENSION")
    (docs/'child').mkdir()
    (docs/'child'/'child.txt').write_text('nested')
    (docs/'wrong.md').write_bytes(b'\xff\xfe\x00')
    profile=root/'documents-profile';profile.mkdir()
    prefs={'serein.ai.enabled':True}
    with run(profile,extra_prefs=prefs) as d:
        d.chrome("window.openTrustedLinkIn('chrome://serein/content/ai.html','current')")
        wait(d,"el('workspace')&&!el('workspace').hidden")
        result=ui(d,"W.show('library');return W.listLocalFolder(arguments[0]).then(()=>true,e=>e.toString())",str(docs))
        assert result is True,result
        assert ui(d,"return el('folderFiles').childElementCount===4&&!el('folderFiles').querySelector(':checked')")
        def preview(names):
            ui(d,"""for(const line of el('folderFiles').children)line.firstChild.checked=arguments[0].includes(line.textContent.split(' · ')[0]);
                el('indexFiles').click()""",names)
            wait(d,"el('review').open")
        preview(['selected.md'])
        ui(d,"el('deny').click()")
        assert ai(d,"return AI.records.knowledge.length===0")
        preview(['selected.md','wrong.md'])
        ui(d,"el('approve').click()")
        wait(d,"el('status').textContent.includes('UTF-8')")
        assert ai(d,"return AI.records.knowledge.length===0")
        preview(['selected.md','copy.txt'])
        ui(d,"el('approve').click()")
        wait(d,"el('folderReview').hidden&&!el('indexFiles').disabled")
        assert ai(d,r"""const s=JSON.stringify(AI.records);return AI.records.knowledge.length===1&&
            s.includes('DawnSignal')&&!/REDACTION_SENTINEL|PRIVATE_DO_NOT_INDEX|DISALLOWED_EXTENSION|本地笔记/.test(s)""")
        assert b'DawnSignal' not in (profile/'serein-ai/records.json').read_bytes()
    with run(profile,extra_prefs=prefs) as d:
        assert ai(d,"await AI.load(w);return (await AI.run(w,{query:'DawnSignal',useKB:true})).content.includes('local search')")
    print('Folder consent, invalid UTF-8 rollback, deduplication, redaction, encrypted storage and offline retrieval passed')
def main():
    with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as folder,ThreadingHTTPServer(('127.0.0.1',0),Page) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base='http://127.0.0.1:'+str(server.server_port)
        try:
            browser=Path(folder)/'shortcuts';browser.mkdir()
            shortcuts(browser,base+'/quick')
            folders(Path(folder))
            with run(folder) as d:
                routes(d)
                ui(d,"return W.tab('access')")
                ui(d,"""el('origin').value=arguments[0];el('permissionType').value='serein-script';
                     el('permissionType').onchange();el('permissionAction').value='block';el('applyPermission').click()""",base)
                wait(d,"el('grants').textContent.includes('JavaScript')")
                refused(d,"p.permission(arguments[0],'serein-script','allow')",base)
                visit(d,base,False)
                visit(d,base.replace('127.0.0.1','localhost'),True)
            with run(folder) as d:
                visit(d,base,False)
                js(d,"p.permission(arguments[0],'serein-script','reset')",base)
                visit(d,base,True)
                net(d,r"await n.settings({...R.defaults(),filters:'allow 127.0.0.1\ndeny 127.0.0.0/8'})")
                Page.hits.clear()
                assert not get(d,base+'/blocked',1800) and not Page.hits,Page.hits
                net(d,"await n.settings(R.defaults())")
                assert get(d,base+'/allowed') and '/allowed' in Page.hits
                print("Origin script denial survived restart, server CSP retained, real CIDR firewall and restore passed",flush=True)
        finally:server.shutdown()
if __name__=='__main__':main()

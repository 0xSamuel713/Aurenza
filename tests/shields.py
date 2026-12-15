"""Native UI, rules, statistics, asynchronous lists and restart, using a disposable Gecko profile."""
from driver import run,TMP
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading,time,tempfile,shield
from pathlib import Path
import json
hits=[]
class Pages(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        hits.append(self.path)
        self.send_response(200)
        self.send_header("Cache-Control","no-store")
        if self.path.startswith("/page"):
            self.send_header("Content-Type","text/html")
            content=f"""<!doctype html><meta charset="utf-8"><title>Controls</title><div class="广告位">Ad</div><div id="推广">Ad</div>
            <main><div id="target">Pick this area</div><button id="ordinary" onclick="document.title='clicked'">Normal</button></main>
            <script src="/keep.js"></script><script src="/ad/slot.js"></script>
            <iframe src="http://localhost:{self.server.server_port}/frame"></iframe>
            <script>setTimeout(()=>{{let b=document.createElement('div');b.className='floating-ad';b.textContent='slot';document.body.append(b)}},80)</script>"""
        else:
            self.send_header("Content-Type","application/javascript")
            content='document.body.dataset.loaded="yes"'
        self.end_headers()
        self.wfile.write(content.encode())
def click(d,selector):
    item=d.call('WebDriver:FindElement',using='css selector',value=selector)
    d.call('WebDriver:ElementClick',id=next(iter(item.values())))
    time.sleep(.4)
def control(d,code):
    return d.chrome("const el=n=>window.document.getElementById('serein-'+n);"+code)
def load(d,server,i):
    hits.clear()
    d.chrome("window.openTrustedLinkIn(arguments[0],'current')",f"http://127.0.0.1:{server.server_port}/page{i}")
    for _ in range(70):
        time.sleep(.1)
        if "/keep.js" in hits and d.js("return document.readyState==='complete'"):break
    time.sleep(.4)
    print("Server",hits,flush=True)
    assert '/keep.js' in hits
def main(server,profile):
    with run(profile) as d:
        assert shield(d,'return s.active')
        assert shield(d,"""s.parseRules('||127.0.0.1/ad/$script\\n||127.0.0.1/ad/$script',true);
          try{s.parseRules('not a valid rule',true);return false}catch{}
          return s.rules==='||127.0.0.1/ad/$script'""")
        load(d,server,1)
        assert '/ad/slot.js' not in hits and '/frame' in hits
        print('UI',control(d,"el('shields').click();return [el('shields').getBoundingClientRect().width,el('panel').textContent]"))
        time.sleep(.4)
        assert control(d,"return el('panel').state==='open' && el('panel').textContent.includes('127.0.0.1')")
        control(d,"el('switch').click();el('panel').hidePopup()")
        load(d,server,2)
        assert '/ad/slot.js' in hits
        control(d,"el('shields').click();el('switch').click();el('mode2').click();el('panel').hidePopup()")
        load(d,server,3)
        assert '/ad/slot.js' not in hits
        assert d.js("return !document.querySelector('.floating-ad').offsetHeight")
        control(d,"el('shields').click()");time.sleep(.3)
        control(d,"el('pick').click()");time.sleep(.4)
        click(d,"#target")
        print('preview',control(d,"return [el('panel').state,el('panel').textContent]"))
        assert d.js("return !document.querySelector('#target').offsetHeight")
        control(d,"el('cancel').click()");time.sleep(.4)
        assert d.js("return !!document.querySelector('#target').offsetHeight")
        control(d,"el('shields').click()");time.sleep(.3)
        control(d,"el('pick').click()");time.sleep(.4)
        click(d,"#target");control(d,"el('commit').click()")
        assert shield(d,"return s.rules.includes('127.0.0.1###target')")
        shield(d,"s.setSite('127.0.0.1',2);s.toggle('127.0.0.1')")
        time.sleep(.4)
        assert d.js("return !!document.querySelector('#target').offsetHeight && !!document.querySelector('.floating-ad').offsetHeight")
        assert shield(d,"s.toggle('127.0.0.1');return s.effectiveLevel('127.0.0.1')===2")
        time.sleep(.4)
        assert d.js("return !document.querySelector('#target').offsetHeight")
        print("In-place toggle and site protection restoration passed")
        shield(d,"s.configure('127.0.0.1',3,77|512)")
        load(d,server,4)
        assert '/frame' not in hits
        click(d,"#ordinary")
        assert d.js("return document.title==='clicked'")
        print('Stats',shield(d,"return [s.stats.all,s.stats.site('127.0.0.1'),s.stats.period(7),s.errors]"))
        assert shield(d,"return s.stats.all.scripts>0 && s.stats.period(1).total===s.stats.site('127.0.0.1').total && !s.errors")
        assert shield(d,"return s.lists.update('local',new TextEncoder().encode('||example.org/promo/$image')).then(x=>x.count)") == 1
        assert shield(d,"""return s.lists.update('local',new TextEncoder().encode('<html>failed')).then(()=>false,()=>s.lists.active.get('local').count===1)""")
        assert shield(d,"return s.lists.enable('local',false).then(()=>!s.lists.active.has('local'))")
        assert shield(d,"return s.lists.enable('local',true).then(()=>s.lists.active.get('local').count===1)")
        print("Cache rollback and offline re-enable passed")
        d.chrome("window.openTrustedLinkIn('about:preferences','current')")
        time.sleep(1.6)
        d.chrome("d.getElementById('serein-settings').click()")
        time.sleep(.8)
        assert d.chrome("return b.currentURI.spec.endsWith('home.html#shield') && !d.getElementById('shield').hidden")
        assert d.chrome("return d.querySelector('#elementRules button')!==null && d.getElementById('period').children.length===4")
        d.chrome("d.querySelector('#elementRules button').click()")
        assert shield(d,"return !s.rules.includes('###target')")
        d.chrome("""const rules=d.getElementById('rules');rules.value+='\\n127.0.0.1###target';
          d.getElementById('save').click()""")
        assert shield(d,"return s.rules.includes('###target')")
        assert shield(d,r"""const extra="! 中文规则\n127.0.0.1##.广告位\n127.0.0.1###推广\n||广告.测试^\n广告.测试##.横幅";
            s.parseRules(s.rules+"\n"+extra,true);
            const good=s.rules;
            for(const bad of ["127.0.0.1##.推广{color:red}","! "+"界".repeat(11000),"||广告.测试/中文","||坏@广告.测试^","! \u202eunsafe"]){
              try{s.parseRules(bad,true);return false}catch{}
            }
            const host=new URL("https://广告.测试/").hostname;
            return s.rules===good && s.user.css.get(host)[0][0]===".横幅" &&
              s.lists.match("https://"+host+"/x","https://example.org/","script",s.user)[0]===1;""")
        print("Preferences entry and international rules passed")
    with run(profile) as d:
        assert shield(d,"return s.lists.ready.then(()=>s.lists.active.get('local')?.count===1)")
        assert shield(d,"return s.stats.ready.then(()=>s.stats.all.scripts>0)")
        load(d,server,5)
        assert '/frame' not in hits
        assert d.js("return !document.querySelector('#target').offsetHeight")
        assert d.js("return ['.广告位','#推广'].every(x=>!document.querySelector(x).offsetHeight) && !!document.querySelector('#ordinary').offsetHeight")
        shield(d,"return s.reset()")
        load(d,server,6)
        assert '/frame' in hits and '/ad/slot.js' in hits
        assert d.js("return !!document.querySelector('#target').offsetHeight")
        assert d.js("return ['.广告位','#推广'].every(x=>!!document.querySelector(x).offsetHeight)")
        print("Shields picker, cancel, persist, dynamic filtering, reset and restart passed")
if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Pages) as server,tempfile.TemporaryDirectory(dir=TMP) as profile:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:main(server,profile)
        finally:server.shutdown()

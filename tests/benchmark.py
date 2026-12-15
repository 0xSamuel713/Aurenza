"""Disposable, sequential public-page measurements. Never use a personal profile."""
import sys,time,os,subprocess,tempfile,json,contextlib,hashlib,urllib.request
from driver import run,TMP,ROOT,Path
sys.path.insert(0,str(TMP/'benchdeps'))
import psutil,websocket
SITES={
 'example':'https://example.org/',
 'wiki':'https://en.wikipedia.org/wiki/Firefox',
 'news':'https://www.theguardian.com/international',
 'youtube':'https://www.youtube.com/',
 'search':'https://www.youtube.com/results?search_query=gecko+browser',
 'watch':'https://www.youtube.com/watch?v=jNQXAC9IVRw&autoplay=0',
 'facebook':'https://www.facebook.com/',
 'instagram':'https://www.instagram.com/',
 'tiktok':'https://www.tiktok.com/',
 'twitch':'https://www.twitch.tv/',
 'dailymotion':'https://www.dailymotion.com/'}
OUT=ROOT/'docs/bench'
OUT.mkdir(parents=True,exist_ok=True)
PREFS={'browser.preonboarding.enabled':False,'browser.aboutwelcome.enabled':False,'browser.shell.checkDefaultBrowser':False,'media.autoplay.default':5,'media.autoplay.blocking_policy':2,'browser.startup.page':0,'datareporting.healthreport.uploadEnabled':False,'datareporting.usage.uploadEnabled':False,'datareporting.policy.dataSubmissionEnabled':False,'browser.tabs.warnOnClose':False}
def sample(pid):
    cpu=ram=0
    parent=psutil.Process(pid)
    for p in [parent,*parent.children(recursive=True)]:
        try:
            t=p.cpu_times();cpu+=t.user+t.system;ram+=p.memory_info().rss
        except psutil.Error: continue
    return cpu,round(ram/1048576,1)
class Brave:
    def __init__(self,pid,ws):
        self.pid=pid;self.ws=ws;self.idx=0
    def cmd(self,name,**kw):
        self.idx+=1
        self.ws.send(json.dumps(dict(id=self.idx,method=name,params=kw)))
        while True:
            msg=json.loads(self.ws.recv())
            if msg.get('id')==self.idx:
                if 'error' in msg: raise ValueError(msg['error'])
                return msg['result']
    def js(self,src):
        return self.cmd("Runtime.evaluate",expression="(()=>{"+src+"})()",returnByValue=True)['result'].get('value')
    def go(self,url):
        self.cmd("Page.navigate",url=url)
@contextlib.contextmanager
def browser(name,proxy=0):
    if name not in ('brave','chrome','edge'):
        prefs=dict(PREFS)
        if proxy:prefs.update({'network.proxy.type':1,'network.proxy.http':'127.0.0.1','network.proxy.http_port':proxy,'network.proxy.failover_direct':False,'dom.security.https_only_mode':False,'dom.security.https_first':False})
        with run(stock=name!='serein',extra_prefs=prefs) as d:
            if name=='ubo':
                xpi=TMP/'ubo.xpi'
                if not xpi.exists():
                    subprocess.run(['curl.exe','-fsSL','https://addons.mozilla.org/firefox/downloads/file/5316374/ublock_origin-1.77.4.xpi','-o',xpi],check=True)
                assert hashlib.sha256(xpi.read_bytes()).hexdigest()=='5ffd52b863d5a02a639423e90252f7a7f8866c5599e360970f4d1f69dfc4b74a'
                addon=d.call('Addon:Install',path=str(xpi))
                print('Installed on disposable Firefox',addon,flush=True)
                assert 'ublock' in str(addon).lower()
            d.go=lambda url:d.chrome('window.gBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})});',url)
            time.sleep(1 if os.environ.get('AURENZA_LOCAL_MATRIX') else 6)
            yield d
        return
    with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as prof:
        exe=Path(os.environ['ProgramFiles'])/'BraveSoftware/Brave-Browser/Application/brave.exe'
        if name=="chrome":exe=Path(os.environ["ProgramFiles"])/"Google/Chrome/Application/chrome.exe"
        if name=="edge":exe=Path(os.environ["ProgramFiles(x86)"])/"Microsoft/Edge/Application/msedge.exe"
        args=[exe,'--headless=new','--no-first-run','--no-default-browser-check','--user-data-dir='+prof,'--remote-debugging-port=0','--autoplay-policy=user-gesture-required','--window-size=1360,960','about:blank']
        if name=='edge':args.append('--edge-skip-compat-layer-relaunch')
        if proxy:args.append('--proxy-server=http=127.0.0.1:'+str(proxy))
        proc=subprocess.Popen(args,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            for _ in range(90):
                time.sleep(.2)
                marker=Path(prof)/'DevToolsActivePort'
                if marker.exists():break
            port=marker.read_text().splitlines()[0]
            tabs=json.load(urllib.request.urlopen('http://127.0.0.1:'+port+'/json/list',timeout=5))
            sock=websocket.create_connection(next(t['webSocketDebuggerUrl'] for t in tabs if t['type']=='page'),suppress_origin=True,timeout=15)
            d=Brave(proc.pid,sock)
            print(d.cmd("Browser.getVersion")['product'],flush=True)
            time.sleep(1 if os.environ.get('AURENZA_LOCAL_MATRIX') else 6)
            try:yield d
            finally:
                try:d.cmd('Browser.close')
                except Exception:pass
                sock.close()
        finally:
            try: proc.wait(timeout=5)
            except subprocess.TimeoutExpired:proc.terminate()
def measure(name):
    rows=[]
    with browser(name) as d:
        for page,url in SITES.items():
            row={'page':page,'url':url}
            try:
                d.go('about:blank');time.sleep(.4)
                if name=='serein': d.chrome('ChromeUtils.importESModule("resource:///modules/Serein.sys.mjs").Shield.clear()')
                cpu,_=sample(d.pid);start=time.monotonic()
                d.go(url)
                data=None
                while time.monotonic()-start<16:
                    time.sleep(.3)
                    try:
                        data=d.js("""let n=performance.getEntriesByType('navigation')[0];
                          if(!location.protocol.startsWith('http')||!n)return null;
                          return {host:location.hostname,title:document.title.slice(0,95),text:document.body?.innerText.length||0,
                            ms:Math.round(n.loadEventEnd),status:n.responseStatus||0,
                            resources:performance.getEntriesByType('resource').length,
                            video:document.querySelectorAll('video').length,adSlots:document.querySelectorAll('ytd-ad-slot-renderer,ytd-display-ad-renderer').length}""")
                        if data and data['ms']>0: break
                    except Exception:pass
                if not data: raise ValueError("No HTTP page result")
                time.sleep(1)
                after,ram=sample(d.pid)
                row.update(data,seconds=round(time.monotonic()-start,2),rss=ram,cpu=round(after-cpu,3))
                if name=='serein':
                    row['blocked']=d.chrome('return ChromeUtils.importESModule("resource:///modules/Serein.sys.mjs").Shield.counts')
            except Exception as e:row['error']=str(e)[:160]
            rows.append(row); print(name,row,flush=True)
            (OUT/(name+'.json')).write_text(json.dumps(rows,indent=2,ensure_ascii=False),encoding='utf-8')
if __name__=='__main__':
    for name in sys.argv[1:]:measure(name)

"""Minimal Marionette client for a disposable profile and loopback-only testing."""
from pathlib import Path
from contextlib import contextmanager
import json, socket, time, subprocess, tempfile, os, sys, base64
ROOT=Path(__file__).resolve().parents[1]
TMP=ROOT/'.build'
APP=ROOT/'dist/Phase7/Aurenza/runtime'
class Driver:
    def __init__(self, sock):
        self.sock=sock
        self.stream=sock.makefile('rb')
        self.i=0
        print(self.read())
    def read(self):
        length=b''
        while (b:=self.stream.read(1))!=b':':
            if not b: raise EOFError()
            length+=b
        return json.loads(self.stream.read(int(length)))
    def call(self,name,**args):
        self.i+=1
        msg=json.dumps([0,self.i,name,args]).encode()
        self.sock.sendall(str(len(msg)).encode()+b':'+msg)
        while True:
            kind,n,err,value=self.read()
            if kind==1 and n==self.i: break
        if err: raise RuntimeError(err)
        return value.get('value',value) if isinstance(value,dict) else value
    def js(self,code,*args):
        return self.call('WebDriver:ExecuteScript',script=code,args=args,newSandbox=True,sandbox='default')
    def nav(self,url):
        self.call('WebDriver:Navigate',url=url)
    def chrome(self,code,*args):
        self.call('Marionette:SetContext',value='chrome')
        try: return self.js('const b=window.gBrowser.selectedBrowser, d=b.contentDocument; '+code,*args)
        finally: self.call('Marionette:SetContext',value='content')
    def screenshot(self,name):
        (TMP/name).write_bytes(base64.b64decode(self.call('WebDriver:TakeScreenshot',full=False)))
@contextmanager
def run(profile=None,private=False,stock=False,extra_prefs=None):
    with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as d:
        profile=Path(profile or d)
        with socket.socket() as s:
            s.bind(('127.0.0.1',0))
            port=s.getsockname()[1]
        (profile/'user.js').write_text('user_pref("marionette.port", %d);\nuser_pref("devtools.console.stdout.content", true);\n'%port)
        log=(TMP/os.environ.get('SEREIN_TEST_LOG','stock.log' if stock else 'browser.log')).open('wb')
        app=TMP/'mozilla16201/core' if stock else APP
        args=[app/'firefox.exe']+([] if stock else ['-app',app/'browser/application.ini'])+['-no-remote','-profile',profile,'-headless','-marionette']

        with (profile/'user.js').open('a') as user:
            for key,value in (extra_prefs or {}).items():
                user.write('user_pref('+json.dumps(key)+','+json.dumps(value)+');\n')
            user.write('user_pref("remote.prefs.recommended", false);\n')
            user.write('user_pref("focusmanager.testmode", true);\nuser_pref("browser.tabs.remote.unloadDelayMs",0);\n')
            user.write('user_pref("browser.privatebrowsing.autostart", '+json.dumps(private)+');\n')
        p=subprocess.Popen(args,stdout=log,stderr=log,cwd=app,env=dict(os.environ,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1',MOZ_HEADLESS_WIDTH='1360',MOZ_HEADLESS_HEIGHT='960'))
        client=None
        try:
            end=time.monotonic()+30
            while time.monotonic()<end and p.poll()==None:
                try:
                    sock=socket.create_connection(('127.0.0.1',port),0.5)
                    break
                except OSError: time.sleep(.1)
            else: raise RuntimeError(('Marionette unavailable',p.poll()))
            sock.settimeout(25)
            client=Driver(sock)
            client.pid=p.pid
            client.process=p
            info=client.call('WebDriver:NewSession',capabilities={'alwaysMatch':{}})
            print('Browser',info['capabilities']['browserVersion'])
            time.sleep(1.3)
            handles=client.call('WebDriver:GetWindowHandles')
            print('Tabs',len(handles))
            client.call('WebDriver:SwitchToWindow',handle=handles[0])
            yield client
        finally:
            if client:
                try: client.call('Marionette:Quit',flags=['eAttemptQuit'])
                except Exception: pass
                client.sock.close()
            try: p.wait(timeout=6)
            except subprocess.TimeoutExpired: p.terminate(); p.wait()
            log.close()
if __name__=='__main__':
    with run() as driver:
        time.sleep(1)
        print(driver.chrome("""return Services.console.getMessageArray().map(m=>m.message).filter(m=>/serein|wasm/i.test(m)).map(m=>m.slice(0,350)).slice(-10)"""))
        print('initial',driver.chrome("return [b.currentURI.spec,d?.title,d?.body?.innerText?.slice(0,200),Services.policies.status,Services.prefs.getBoolPref('datareporting.healthreport.uploadEnabled'),Services.prefs.getStringPref('browser.startup.homepage'), ChromeUtils.importESModule('resource:///modules/Serein.sys.mjs').Shield.active]"))
        driver.call('Marionette:SetContext',value='chrome')
        driver.screenshot('home.png')

"""Advance last-access time only. Use real Gecko background tabs and a local page."""
from driver import run
from network import ThreadingHTTPServer,Handler,threading
import time
with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,run() as d:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    d.chrome("""window.mm=ChromeUtils.importESModule("resource:///modules/MemorySaver.sys.mjs").MemorySaver;
      if(window.mm.timer)throw Error("enabled by default");
      const g=window.gBrowser;
      window.sleepTest=[0,1,2].map(i=>g.addTrustedTab(arguments[0]+i,{inBackground:true}));
      g.pinTab(window.sleepTest[0]);""",f'http://127.0.0.1:{server.server_port}/page')
    time.sleep(2)
    d.chrome("""for(let t of window.sleepTest.slice(0,2))t._lastAccessed=Date.now()-3600000;
      Services.prefs.setIntPref('aurenza.sleep',30)""")
    assert d.chrome("return window.mm.sweep()")
    time.sleep(.35)
    assert d.chrome("return window.sleepTest.map(t=>t.hasAttribute('pending'))")==[False,True,False]
    d.chrome("""Services.prefs.setIntPref("aurenza.sleep",0);
        window.gBrowser.selectedTab=window.sleepTest[1]""")
    time.sleep(.9)
    assert d.chrome("return !window.mm.timer && !window.sleepTest[1].hasAttribute('pending') && b.currentURI.spec.endsWith('page1')")
    print('Idle tab released and restored. Pinned and recent tabs retained. Scheduler disabled.')
    server.shutdown()

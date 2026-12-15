"""Real settings, cleanup ranges, expiry and profile restart."""
import tempfile,time
from sync import js,run,TMP
from peer import ui
from pathlib import Path
with tempfile.TemporaryDirectory(dir=TMP) as tmp:
    with run(tmp) as d:
        d.chrome("window.openTrustedLinkIn('about:preferences','current')")
        time.sleep(2)
        d.chrome("d.getElementById('serein-ownership').click()")
        time.sleep(1.3)
        print("Settings",d.chrome("return b.currentURI.spec"))
        assert ui(d,"return !el('data').hidden && el('inventory').children.length>9")
        for name in ['privacy','cleanup','encryption','backup','access','sync','devices','audit','data']:
            ui(d,"return W.tab(arguments[0])",name)
            assert ui(d,"return !el(arguments[0]).hidden && el('centerNav').children.length===9",name)
        print("Nine settings pages passed",flush=True)
        assert ui(d,"return typeof window.PlacesCommandHook?.showPlacesOrganizer==='function'")
        js(d,"""p.permission('https://example.org','camera','block');
           p.permission('https://example.org','microphone','block');
           p.permission('https://example.org','camera','reset');""")
        assert js(d,"return x.permissions().filter(i=>i.principal.origin==='https://example.org').map(i=>i.type)")==['microphone']
        js(d,"""const {PlacesUtils:u}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
          for(let minutes of [2,30,2000,50000])await u.history.insert({url:'https://example.org/'+minutes,
              visits:[{date:new Date(Date.now()-minutes*60000)}]})""")
        count="return (await x.collect(['history'],window)).items.history.filter(v=>v.url.startsWith('https://example.org/')).length"
        assert js(d,count)==4
        js(d,"await p.clear(['history'],15)")
        print('Remaining after 15 minutes',js(d,count))
        assert js(d,count)==3
        js(d,"Services.prefs.setIntPref('serein.historyDays',1);await p.expire()")
        assert js(d,count)==1
        js(d,"p.setShutdown(['browsingHistoryAndDownloads']);s.setLevel(4,735)")
        print('Expiry passed, exiting')
    with run(tmp) as d:
        print("Remaining after shutdown",js(d,count))
        assert js(d,count)==0
        assert js(d,'return s.level===4 && p.custom===735')
        print('Shutdown cleanup and custom settings retained')
        locked=js(d,"""const t=Cc["@mozilla.org/security/internalkeytoken;1"].createInstance(Ci.nsIPKCS11Token);
            const key=Services.uuid.generateUUID().toString();
            await t.changePassword("",key);
            if(!t.hasPassword||!t.isLoggedIn)return false;
            await p.lock();
            return !t.isLoggedIn""")
        assert locked
        print("Temporary NSS profile primary password and logout passed")

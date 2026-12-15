"""Exercise real Gecko windows, packaged configuration, clipboard, QR and tab navigation.
Only the disposable runtime copy gets temporary non-empty payment options.
"""
import json,shutil,subprocess,tempfile,time,zipfile
from pathlib import Path
from contextlib import contextmanager
import driver
from driver import ROOT,TMP,run

page="chrome://serein/content/help.html"
def ui(d,code,*args):
    return d.chrome('const el=id=>d.getElementById(id),w=d.defaultView;'+code,*args)

def wait(d,expr):
    for _ in range(80):
        if d.chrome("return !!("+expr+")"):return
        time.sleep(.1)
    raise AssertionError("Timed out: "+expr)

def guard(d):
    # Cancel all HTTP(S) channels before transmission. Observe test tabs in memory.
    d.chrome("""window.testRequests=[];
      window.localGuard=ch=>{
        ch.QueryInterface(Components.interfaces.nsIHttpChannel);
        ch.cancel(Components.results.NS_BINDING_ABORTED);
        const info=ch.loadInfo;
        if(info.browsingContext?.isContent)window.testRequests.push({
          url:ch.URI.spec,system:info.triggeringPrincipal.isSystemPrincipal,
          referrer:!!ch.referrerInfo?.originalReferrer,opener:!!info.browsingContext.opener
        });
      };
      Services.obs.addObserver(window.localGuard,"http-on-modify-request");""")

@contextmanager
def sandbox(config):
    original=driver.APP
    with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as tmp:
        try:
            runtime=Path(tmp)/"Aurenza/runtime"
            shutil.copytree(original,runtime)
            target=runtime/"browser/omni.ja"
            with zipfile.ZipFile(original/"browser/omni.ja") as src,zipfile.ZipFile(target,"w") as dest:
                assert "modules/sponsorship.json" in src.namelist()
                for entry in src.infolist():
                    value=src.read(entry)
                    if entry.filename=="modules/sponsorship.json":
                        value=json.dumps(config).encode()
                    if entry.filename=="defaults/preferences/firefox.js":
                        value+=b'\npref("aurenza.support.available",'+json.dumps(bool(config)).encode()+b');\n'
                    dest.writestr(entry,value)
            driver.APP=runtime
            yield
        finally:
            driver.APP=original

def visit(d,settings=False):
    if settings:
        count=d.chrome("return window.gBrowser.tabs.length")
        d.chrome('window.openTrustedLinkIn("about:preferences","current")')
        wait(d,"d?.getElementById('helpButton')?.textContent.trim()")
        assert ui(d,'return el("helpButton").textContent.trim()') in ["帮助与反馈","Help & Feedback"]
        ui(d,'el("helpButton").scrollIntoView();el("helpButton").click()')
        wait(d,"window.gBrowser.tabs.length==="+str(count+1))
    else:d.chrome('window.openTrustedLinkIn(arguments[0],"current")',page)
    wait(d,"d?.getElementById('support') && !d.querySelector('main').hidden")
    assert d.chrome("return b.currentURI.spec")==page
    time.sleep(.25)

def click(d,name):
    ui(d,'el(arguments[0]).click()',name)
    time.sleep(.15)

def language(d,code):
    ui(d,"""const n=d.querySelector('dialog .language');n.value=arguments[0];
       n.dispatchEvent(new w.Event("change"))""",code)

def snapshot(d,name):
    d.call("Marionette:SetContext",value="chrome")
    try:d.screenshot("support-"+name+".png")
    finally:d.call("Marionette:SetContext",value="content")

def sizes(d):
    for width,height in [(1200,810),(768,780),(375,690),(320,540)]:
        ui(d,"""b.style.minWidth='0px';b.style.maxWidth=arguments[0]+'px';
         b.style.width=arguments[0]+'px';b.style.maxHeight=arguments[1]+'px';""",width,height)
        time.sleep(.18)
        layout=ui(d,"""const dialog=el('sponsor');
          const visible=[...dialog.querySelectorAll('button,select,canvas,code')].filter(n=>n.offsetWidth);
          return [w.innerWidth,w.innerHeight,d.documentElement.scrollWidth<=d.documentElement.clientWidth,
            dialog.scrollWidth<=dialog.clientWidth,visible.every(n=>n.scrollWidth<=n.clientWidth+1),
            dialog.getBoundingClientRect().bottom<=w.innerHeight+1];""")
        assert layout[0]==width and all(layout[2:]),layout
        print("Viewport and dialog fit",layout[:2],flush=True)
        ui(d,'el("later").scrollIntoView({block:"nearest"})')
        assert ui(d,'return el("later").getBoundingClientRect().bottom<=w.innerHeight+1')
        ui(d,'el("sponsor").scrollTop=0')

def empty():
    with run() as d:
        guard(d)
        assert not d.chrome('return Services.prefs.prefHasUserValue("aurenza.support.days")')
        visit(d,True);click(d,"support")
        assert ui(d,"""return el('sponsor').open && !el('empty').hidden && el('providers').hidden &&
           el('network').options.length===0 && el('crypto').hidden && !el('providers').childElementCount &&
           el('intro').textContent==='喜欢这款浏览器吗？' && el('notice').hidden &&
           el('options').textContent.includes('不会计时或提醒')""")
        snapshot(d,"empty")
        language(d,"en")
        assert ui(d,"return el('intro').textContent==='Enjoy using our browser?' && el('later').textContent==='Maybe Later'")
        click(d,"later")
        assert ui(d,"return !el('sponsor').open && document.activeElement!==null")
        click(d,"support")
        assert ui(d,"return el('sponsor').open && el('optional').textContent.includes('completely optional')")
        click(d,"later")
        assert d.chrome("return !window.testRequests.length")
        print("Empty configuration, no provider requests, preferences navigation, language and dismissal passed",flush=True)

def check_address(d,key,account):
    ui(d,"""const sel=el("network");sel.value=arguments[0];
        sel.dispatchEvent(new w.Event("change"))""",key)
    assert ui(d,"""const c=el('qr'),{jsQR}=ChromeUtils.importESModule("resource:///modules/DecodeQR.sys.mjs");
      const decoded=jsQR(c.getContext("2d").getImageData(0,0,c.width,c.height).data,c.width,c.height);
      return !c.hidden && !!decoded && decoded.data===arguments[0] &&
          el('address').textContent===arguments[0] && el('copied').textContent==='' &&
          !!el("payment").querySelector(".warning").offsetHeight;""",account),key
    click(d,"copy")
    assert ui(d,"""const Ci=Components.interfaces;
      const transfer=Components.classes["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
      transfer.init(null);transfer.addDataFlavor("text/plain");
      Services.clipboard.getData(transfer,Ci.nsIClipboard.kGlobalClipboard);
      const out={};transfer.getTransferData("text/plain",out);
      const matched=out.value.QueryInterface(Ci.nsISupportsString).data===arguments[0];
      if (matched) Services.clipboard.emptyClipboard(Ci.nsIClipboard.kGlobalClipboard);
      return matched && ["已复制地址","Address copied"].includes(el("copied").textContent);""",account),key
    print("Display, clipboard and independent QR decode passed",key,flush=True)

def outbound(d,key,target):
    ui(d,"window.testRequests=[];window.startTab=window.gBrowser.selectedTab")
    click(d,key)
    wait(d,"window.testRequests.length>0")
    assert d.chrome("""const r=window.testRequests[0];
       return r.url===arguments[0] && !r.system && !r.referrer && !r.opener &&
         window.gBrowser.selectedTab!==window.startTab && window.gBrowser.tabs.length===2""",target),key
    d.chrome("""const g=window.gBrowser;g.removeTab(g.selectedTab,{animate:false})""")
    wait(d,"window.gBrowser.selectedTab===window.startTab && d?.getElementById('sponsor')?.open")

def configured(test):
    with run() as d:
        guard(d);visit(d)
        assert ui(d,"""return el('notice').hidden && !el('sponsor').open &&
            Services.prefs.getIntPref("aurenza.support.days")===1""")
        click(d,"support")
        assert ui(d,"return el('providers').childElementCount===4 && el('network').options.length===4 && el('empty').hidden")
        click(d,"openCrypto")
        for i,(key,value) in enumerate(test["cryptoWallets"].items()):
            if i==2:language(d,"en")
            check_address(d,key,value)
        assert d.chrome("return !window.testRequests.length")
        assert ui(d,"return el('githubSponsorsUrl').innerText.includes('Support Development — $10') && el('kofiUrl').innerText.includes('Choose an Amount')")
        for amount in ("5","25","50","","10"):
            assert ui(d,'''el("amount").value=arguments[0];el("amount").dispatchEvent(new w.Event("change"));
                return el("githubSponsorsUrl").innerText.includes(arguments[0]?"$"+arguments[0]:"Choose an Amount")''',amount)
        ui(d,'Services.prefs.setStringPref("serein.theme","light")')
        time.sleep(.15)
        light=ui(d,"return w.getComputedStyle(el('sponsor')).backgroundColor")
        sizes(d)
        ui(d,'Services.prefs.setStringPref("serein.theme","dark")')
        time.sleep(.15)
        assert ui(d,"return w.getComputedStyle(el('sponsor')).backgroundColor")!=light
        language(d,"zh");sizes(d)
        for key in ("githubSponsorsUrl","kofiUrl","buyMeACoffeeUrl","paypalUrl"):outbound(d,key,test[key])
        click(d,"later")
        assert ui(d,"""return !el("sponsor").open &&
          Number(Services.prefs.getStringPref("aurenza.support.after","0"))-Date.now()>=90*86400000-5000""")
        print("Four new tabs, null authority, no opener/referrer, 90-day deferral passed",flush=True)

def partial(test):
    with sandbox({"githubSponsorsUrl":"javascript:alert(1)","kofiUrl":test["kofiUrl"],
                  "buyMeACoffeeUrl":"https://buymeacoffee.com.evil.invalid/user",
                  "cryptoWallets":{"USDT_TRC20":"","USDT_ERC20":"not an address",
                      "USDC_ERC20":test["cryptoWallets"]["USDC_ERC20"]}}),run() as d:
        guard(d);visit(d);click(d,"support")
        assert ui(d,"""return el("providers").childElementCount===1 && !!el("kofiUrl") &&
          !el("githubSponsorsUrl") && !el("buyMeACoffeeUrl") &&
          el("network").options.length===1 && el("network").value==="USDC_ERC20" """)
        click(d,"openCrypto")
        assert ui(d,'return el("address").textContent===arguments[0]',test["cryptoWallets"]["USDC_ERC20"])
        click(d,"close")
        assert ui(d,'return !el("sponsor").open && !el("address").textContent && !window.testRequests.length')
        print("Partial and malformed configuration, single network and close control passed",flush=True)

def reminders():
    days="aurenza.support.days"
    with tempfile.TemporaryDirectory(dir=TMP) as profile:
        with run(profile,extra_prefs={days:29}) as d:
            guard(d);visit(d,True)
            wait(d,"d?.getElementById('notice')?.hidden===false")
            assert ui(d,"""return !el('sponsor').open && Services.prefs.getIntPref(arguments[0])===30 &&
                         Services.prefs.getBoolPref('aurenza.support.shown')""",days)
            click(d,"dismiss")
            assert ui(d,'return el("notice").hidden')
        with run(profile) as d:
            guard(d);visit(d)
            assert ui(d,"""return el('notice').hidden && Services.prefs.getBoolPref('aurenza.support.shown')
                         && Services.prefs.getIntPref(arguments[0])===30""",days)
        print("Day 30 inline notice, dismissal and restart persistence passed",flush=True)
    with run(private=True,extra_prefs={days:30}) as d:
        guard(d);visit(d)
        assert ui(d,"""return window.PrivateBrowsingUtils.isWindowPrivate(window) && el("options").hidden &&
            el("notice").hidden && !Services.prefs.prefHasUserValue("aurenza.support.lastDay")""")
        click(d,"support");language(d,"en");click(d,"later")
        assert ui(d,"""return ["aurenza.help.language","aurenza.support.after","aurenza.support.shown"]
            .every(k=>!Services.prefs.prefHasUserValue(k))""")
        print("Private window has no notice or persistent reminder/language updates",flush=True)
    with run(extra_prefs={days:30}) as d:
        guard(d)
        d.chrome("window.fullScreen=true")
        wait(d,"window.fullScreen")
        visit(d)
        assert ui(d,'return el("notice").hidden && !Services.prefs.getBoolPref("aurenza.support.shown",false)')
        d.chrome("window.fullScreen=false")
        wait(d,"!window.fullScreen")
        d.chrome("""window.paymentTab=window.gBrowser.addTrustedTab("chrome://serein/content/wallet.html",
             {inBackground:true})""")
        wait(d,"window.paymentTab.linkedBrowser.currentURI.spec.endsWith('wallet.html')")
        visit(d,True)
        assert ui(d,'return el("notice").hidden && !Services.prefs.getBoolPref("aurenza.support.shown",false)')
        d.chrome("window.gBrowser.removeTab(window.paymentTab,{animate:false})")
        wait(d,"window.gBrowser.tabs.length===2")
        # The closing wallet's tab stays in Gecko's browser list during teardown.
        # Reload only once the page is foregrounded and all its siblings have settled.
        wait(d,"ChromeUtils.importESModule('resource:///modules/Reminder.sys.mjs').Reminder.safeContext(window,d)")
        d.chrome("window.gBrowser.reloadTab(window.gBrowser.selectedTab)")
        wait(d,"d?.getElementById('notice')?.hidden===false")
        click(d,"never")
        assert ui(d,"""return el("notice").hidden && !el("reminders").checked &&
            !Services.prefs.getBoolPref("aurenza.support.reminders")""")
        click(d,"reminders")
        assert ui(d,'return Services.prefs.getBoolPref("aurenza.support.reminders")')
        click(d,"reminders")
        assert ui(d,'return !Services.prefs.getBoolPref("aurenza.support.reminders")')
        print("Fullscreen and wallet-tab suppression, never and settings toggle passed",flush=True)
    with run(extra_prefs={days:29,"aurenza.support.reminders":False}) as d:
        guard(d);visit(d)
        assert ui(d,"""return el("notice").hidden && !el("reminders").checked &&
            !Services.prefs.prefHasUserValue("aurenza.support.lastDay")""")
        click(d,"reminders")
        assert ui(d,'return Services.prefs.getIntPref(arguments[0])===30',days)
        click(d,"support");click(d,"later")
        visit(d,True)
        assert ui(d,"""return el("notice").hidden && !Services.prefs.getBoolPref("aurenza.support.shown",false)
                     && Number(Services.prefs.getStringPref("aurenza.support.after"))>Date.now()""")
        print("No counting while opted out, re-enable and active cooldown passed",flush=True)

def main():
    subprocess.run(["node","tests/support.mjs"],cwd=ROOT,check=True)
    test=json.loads(subprocess.check_output(["node","tests/support.mjs","--fixture"],cwd=ROOT))
    with zipfile.ZipFile(driver.APP/"browser/omni.ja") as package:
        data=package.read("modules/sponsorship.json")
        assert data==(TMP/"wallet/sponsorship.json").read_bytes()
        flag=b'true' if json.loads(data) else b'false'
        assert b'pref("aurenza.support.available",'+flag+b');' in package.read("defaults/preferences/firefox.js")
    if json.loads(data):
        with sandbox({}):empty()
    else:
        empty()
    partial(test)
    with sandbox(test):
        configured(test)
        reminders()

if __name__=="__main__":main()

from network import Handler, ThreadingHTTPServer, threading, hits
from driver import run, time

def check(dr,server):
    def dom(code,*args):
        return dr.chrome('const el=id=>d.getElementById(id); '+code,*args)
    def click(selector):
        dom("d.querySelector(arguments[0]).click()",selector)
        time.sleep(.18)
    def snap(name):
        dr.call("Marionette:SetContext",value="chrome")
        dr.screenshot(name+".png")
        dr.call("Marionette:SetContext",value="content")
    assert dom('return el("status").textContent.includes("标准")')
    prefs=dr.chrome('return ["datareporting.healthreport.uploadEnabled","datareporting.policy.dataSubmissionEnabled","toolkit.telemetry.enabled","browser.search.suggest.enabled","dom.security.https_only_mode","privacy.trackingprotection.enabled","browser.aboutwelcome.enabled"].map(n=>Services.prefs.getBoolPref(n))')
    print('privacy prefs',prefs)
    assert prefs==[False,False,False,False,True,True,False]
    results=dom("""const resolve=d.defaultView.destination;
      return arguments[0].map(v=>{try{return resolve(v)}catch{return 'blocked'}})""",[
      "localhost:8000/private","192.168.1.1/settings","[::1]:9000","内网.测试","file:///C:/private",
      "user:pass@example.org","javascript:alert(1)",r"C:\personal\notes","site:example.org privacy"])
    assert results[:3]==["https://localhost:8000/private","https://192.168.1.1/settings","https://[::1]:9000/"]
    assert results[3].startswith("https://xn--") and results[4:8]==["blocked"]*4 and "duckduckgo.com" in results[-1]
    print("Local addresses, IDNs and private path search safeguards passed")
    assert dom("return el('manageQuick').getBoundingClientRect().top >= el('search').getBoundingClientRect().bottom+8")
    snap('home')
    click('[data-level="2"]')
    assert dom('return el("status").textContent.includes("增强") && Services.prefs.getIntPref("network.cookie.cookieBehavior")===1')
    click('[data-tab="shield"]')
    dom('el("rules").value="||localhost^$third-party"')
    click('#save')
    dom('el("site").value="example.org"')
    click('#siteForm button')
    assert dom('return el("sites").textContent.includes("example.org")')
    click('#sites button')
    click('[data-tab="audit"]')
    click('#toggle')
    click('nav [data-tab="home"]')
    dom('el("query").value=arguments[0]',f'http://127.0.0.1:{server.server_port}/page77')
    click('#search button')
    time.sleep(.7)
    print('search GET',hits)
    assert '/good.js' in hits and not any(p.startswith('/test.js') for p in hits)
    dr.chrome('window.BrowserCommands.openTab()')
    time.sleep(.5)
    handles=dr.call('WebDriver:GetWindowHandles')
    assert len(handles)==2
    snap("tabs")
    for _ in range(40):
        time.sleep(.15)
        if dr.chrome('return d?.getElementById("total")?.textContent && b.currentURI.spec.startsWith("chrome://serein/")'): break
    print('tabs',dr.chrome('return Array.from(window.gBrowser.browsers,x=>x.currentURI.spec)'))
    print('new tab',dr.chrome('return b.currentURI.spec'))
    assert dom('return el("total").textContent!=="0"')
    click('[data-tab="audit"]')
    assert dom('return el("events").textContent.includes("localhost")')
    dr.chrome('''const p=Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI("https://example.org"),{});
                 Services.perms.addFromPrincipal(p,"camera",Services.perms.DENY_ACTION);''')
    click('[data-tab="data"]')
    time.sleep(.9)
    print('data',dom('return [el("path").textContent,el("usage").textContent,el("storage").textContent,el("toast").textContent]'))
    snap("data")
    assert dom('return el("storage").textContent.includes("127.0.0.1") && el("path").textContent.length>0')
    assert dom('return el("permissions").textContent.includes("example.org")')
    click('#permissions button')
    assert not dom('return el("permissions").textContent.includes("example.org")')
    assert dom('return Services.dirsvc.get("GreD",Components.interfaces.nsIFile).parent.path.endsWith("Aurenza")')
    assert dom('return typeof d.defaultView.Components!=="undefined"')
    dom('el("theme").value="dark";el("theme").dispatchEvent(new d.defaultView.Event("change"))')
    click('nav [data-tab="home"]')
    snap('dark')
    assert dom('return d.documentElement.dataset.theme==="dark"')
    print("Home, tabs, navigation, settings, site storage and audit UI passed")

if __name__=="__main__":
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,run() as dr:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try: check(dr,server)
        finally: server.shutdown()

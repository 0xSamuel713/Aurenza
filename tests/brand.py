"""Exercise the real Gecko search engine, address bar and profile upgrade."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit,parse_qs
import time,json
import driver
from driver import ROOT,TMP,run
from sync import js

service="""const s=ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs").SearchService;
const input=window.gURLBar.inputField, engine=d?.getElementById("engine");"""
query="Aurenza 浏览 + & test"

def inspect(d):
    return d.chrome(service+"""
      return {app:Services.appinfo.name,engine:s.defaultEngine.name,privateEngine:s.defaultPrivateEngine.name,
        appDefault:s.appDefaultEngine.name,placeholder:input.placeholder,home:engine?.value,
        title:d?.title,submission:s.defaultEngine.getSubmission(arguments[0],null,"keyword").uri.spec,
        privateSubmission:s.defaultPrivateEngine.getSubmission(arguments[0],null,"keyword").uri.spec};
    """,query)

def check_url(url):
    u=urlsplit(url)
    assert u.scheme=="https" and u.netloc=="duckduckgo.com" and parse_qs(u.query)=={"q":[query]},url

def check(d):
    x=inspect(d)
    print("Gecko", x["app"], x["engine"], x["privateEngine"], x["placeholder"], flush=True)
    assert x["app"]=="Aurenza" and x["engine"]==x["privateEngine"]==x["appDefault"]=="DuckDuckGo"
    assert "DuckDuckGo" in x["placeholder"] and "Google" not in x["placeholder"]
    for field in ("submission","privateSubmission"):check_url(x[field])
    if x["home"]:
        assert x["home"]=="DuckDuckGo" and "Aurenza" in x["title"]
        check_url(d.chrome("return d.defaultView.destination(arguments[0])",query))
    return x

def submit(d):
    # Cancel before transmission. Exercise the normal address bar command, not a constructed URL.
    d.chrome("""const bar=window.gURLBar;
      const observer=ch=>{
        ch.QueryInterface(Components.interfaces.nsIHttpChannel);
        if(ch.loadInfo.externalContentPolicyType!==Components.interfaces.nsIContentPolicy.TYPE_DOCUMENT)return;
        const url=ch.URI.spec;
        ch.cancel(Components.results.NS_BINDING_ABORTED);
        window.aurenzaTestURI=url;
        Services.obs.removeObserver(observer,"http-on-modify-request");
      };
      Services.obs.addObserver(observer,"http-on-modify-request");
      bar.focus();bar.value=arguments[0];bar.handleCommand();""",query)
    for _ in range(60):
        url=d.chrome("return window.aurenzaTestURI || ''")
        if url:check_url(url);return url
        time.sleep(.1)
    raise AssertionError("No address bar request observed")

def choose(d,name):
    return d.chrome(service+"""const e=s.getEngineByName(arguments[0]);
        return s.setDefault(e,s.CHANGE_REASON.USER).then(()=>s.defaultEngine.name)""",name)

def main():
    results={}
    with run() as d:
        results["fresh"]=check(d)
        results["addressBar"]=submit(d)
    with run(private=True) as d:results["private"]=check(d)
    with TemporaryDirectory(dir=TMP) as profile:
        current=driver.APP
        old=ROOT/'dist/Phase6.3/Aurenza/runtime'
        sealed=None
        rule="||upgrade-check.invalid^"
        if (old/'firefox.exe').exists():
            driver.APP=old
            try:
                with run(profile) as d:
                    oldState=inspect(d)
                    results["beforeUpgrade"]=[oldState["app"],oldState["engine"]]
                    d.chrome('Services.prefs.setIntPref("serein.engine",0)')
                    js(d,"s.parseRules(arguments[0],true)",rule)
                    data=js(d,"return x.collect(['rules'],window)")
                    sealed=js(d,"return v.seal(arguments[0])",data)
                    assert rule not in json.dumps(sealed)
            finally:driver.APP=current
        else:
            # Same on-disk prefs for clean builders without the previous distribution.
            (Path(profile)/'prefs.js').write_text('user_pref("serein.engine", 2);\nuser_pref("serein.rules", "'+rule+'");\nuser_pref("browser.urlbar.placeholderName", "Google");\n')
        with run(profile) as d:
            results["upgraded"]=check(d)
            assert js(d,'return s.rules')==rule
            if sealed:
                assert js(d,"return v.unseal(arguments[0])",sealed)==data
                results["previousCiphertextOpened"]=True
            assert choose(d,"Google")=="Google"
            d.chrome('Services.prefs.setIntPref("serein.engine",2)')
        with run(profile) as d:
            x=inspect(d)
            assert x["engine"]==x["home"]=="Google" and x["appDefault"]=="DuckDuckGo",x
            results["explicitChangeAfterRestart"]=x["engine"]
            assert choose(d,"DuckDuckGo")=="DuckDuckGo"
    (TMP/'search-070.json').write_text(json.dumps(results,indent=2,ensure_ascii=False)+'\n','utf8')
    print('Fresh, private, upgraded profile, address bar and persistent explicit engine passed')

if __name__=="__main__":main()

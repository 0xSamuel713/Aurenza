"""Opt-in time-limited capture of browser-only host summaries in a fresh profile."""
from driver import run,ROOT
from network import shield
import time,json
with run() as d:
    shield(d,"s.setAudit(true)")
    time.sleep(18)
    result=shield(d,"""const p=Services.prefs,hosts={};
      for(const e of s.events.filter(e=>e.background)){
        const x=hosts[e.host]??={count:0,bytes:0,https:e.https,completed:0};
        x.count++;x.bytes+=e.bytes||0;if(e.state==='完成')x.completed++
      }
      return {seconds:18,hosts,prefs:Object.fromEntries(['datareporting.healthreport.uploadEnabled','datareporting.usage.uploadEnabled',
        'toolkit.telemetry.enabled','app.shield.optoutstudies.enabled','browser.crashReports.unsubmittedCheck.autoSubmit2',
        'browser.urlbar.suggest.quicksuggest.sponsored','browser.safebrowsing.phishing.enabled','browser.safebrowsing.malware.enabled',
        'identity.fxaccounts.enabled'].map(k=>[k,p.getBoolPref(k,false)]))}""")
    print(result)
    shield(d,"s.events.length=0;return s.lists.update('easyprivacy').then(x=>x.count)")
    result['manualListUpdate']=shield(d,"return s.events.filter(e=>e.background&&e.host==='easylist.to').map(e=>({host:e.host,type:e.type,state:e.state,bytes:e.bytes,https:e.https}))")
    print('Manual update',result['manualListUpdate'])
    (ROOT/'docs/bench/background3.json').write_text(json.dumps(result,indent=2))
    assert shield(d,"""const {Privacy:p}=ChromeUtils.importESModule('resource:///modules/Privacy.sys.mjs');
       Services.prefs.setIntPref('serein.logMinutes',1);for(const e of s.events)e.time-=61000;
       p.prune();return s.events.length===0""")

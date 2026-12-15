"""Read-only public landing pages. No account, form submission or media playback."""
from driver import ROOT,run
import json,time
from urllib.parse import urlsplit
pages=["www.google.com","www.youtube.com","mail.google.com","www.facebook.com","www.instagram.com","www.tiktok.com","www.reddit.com","x.com","github.com","chatgpt.com","www.ebay.com","meet.google.com"]
rows=[]
with run(extra_prefs={'media.autoplay.default':5,'media.autoplay.blocking_policy':2,'media.autoplay.allow-muted':False}) as d:
    for host in pages:
        row={"requested":host}
        try:
            d.chrome("window.openTrustedLinkIn('about:blank','current')")
            time.sleep(.45)
            d.chrome("window.gBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})})","https://"+host+"/")
            for i in range(24):
                time.sleep(.5)
                try:
                    data=d.js("""const t=performance.getEntriesByType('navigation')[0];
                      return {host:location.hostname,https:location.protocol==='https:',state:document.readyState,
                        status:t?.responseStatus,content:!!document.body?.innerText.trim(),errorPage:document.documentURI.startsWith("about:")};""")
                except Exception:continue
                if data.get("host"):row.update(data)
                if row.get('state')=='complete' and row.get('content'):break
        except Exception as e:row['error']=type(e).__name__
        print(row,flush=True);rows.append(row)
        (ROOT/'docs/bench/public-070.json').write_text(json.dumps(rows,indent=2)+'\n')

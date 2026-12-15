"""Paired public-page observations with identical Gecko privacy settings, no saved URLs from subresources."""
import json,time
from benchmark import browser,OUT,SITES
from network import shield
from urllib.parse import urlsplit
rows=[]
for mode in ('off','standard','aggressive'):
    with browser('serein') as d:
        for page in ['youtube','search','watch','news','facebook','instagram','tiktok','twitch','dailymotion']:
            d.go('about:blank')
            time.sleep(.5)
            url=SITES[page]
            host=urlsplit(url).hostname
            shield(d,"""s.clear();s.setSite(arguments[0],arguments[1]==='off'?0:-1);
              s.configure('',arguments[1]==='aggressive'?2:1)""",host,mode)
            d.go(url)
            time.sleep(6)
            data=d.js("""let n=performance.getEntriesByType('navigation')[0],v=document.querySelector('video');
              return {host:location.hostname,ms:Math.round(n.loadEventEnd),http:n.responseStatus,
                text:document.body?.innerText?.length,ready:v?.readyState,
                resources:performance.getEntriesByType('resource').length,
                adContainers:Array.from(document.querySelectorAll('ytd-ad-slot-renderer,ytd-display-ad-renderer,ins.adsbygoogle,.ad-banner')).filter(el=>el.offsetHeight).length}""")
            data.update(page=page,mode=mode,site=shield(d,"return s.stats.site(arguments[0])",host),
                errors=shield(d,'return s.errors||0'))
            rows.append(data)
            print(mode,page,data,flush=True)
            (OUT/'paired.json').write_text(json.dumps(rows,indent=2))

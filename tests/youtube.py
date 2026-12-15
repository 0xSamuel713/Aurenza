"""Observe public YouTube pages in a temporary profile, with autoplay disabled."""
from benchmark import browser,OUT,SITES
from network import shield
import json,time
rows=[]
with browser('serein') as d:
    shield(d,"s.configure('',2);s.setAudit(true)")
    for page,url in [(p,SITES[p]) for p in ('youtube','search','watch')]+[('shorts','https://www.youtube.com/shorts/')]:
        d.go('about:blank')
        time.sleep(.5)
        shield(d,'s.clear()')
        d.go(url)
        time.sleep(9)
        row=d.js("""const player=document.querySelector('#movie_player'),v=document.querySelector('video');
          const visible=sel=>Array.from(document.querySelectorAll(sel)).filter(n=>n.getClientRects().length).length;
          return {host:location.hostname,path:location.pathname,title:document.title.slice(0,90),
            textLength:document.body.innerText.length,player:!!player,video:!!v,paused:v?.paused,ready:v?.readyState,
            width:v?.videoWidth,error:v?.error?.code,playerError:visible('.ytp-error-content-wrap'),
            ads:visible('ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-display-ad-renderer,#movie_player.ad-showing'),
            spinner:visible('.ytp-spinner'),warnings:visible('ytd-enforcement-message-view-model'),
            controls:visible('.ytp-chrome-controls'),dialog:visible('tp-yt-paper-dialog')};""")
        row.update(page=page,blocked=shield(d,"return s.stats.all"),errors=shield(d,'return s.errors||0'))
        rows.append(row)
        print(row,flush=True)
        (OUT/'youtube.json').write_text(json.dumps(rows,indent=2,ensure_ascii=False),encoding='utf-8')

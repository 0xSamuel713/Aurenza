"""Opt-in YouTube SPA metadata and controls. Block media channels before delivery."""
import time,json
from driver import run,ROOT
from network import shield
from youtube_live import video,host
rows=[]
with run(extra_prefs={'media.autoplay.default':5,'media.autoplay.blocking_policy':2,'media.autoplay.allow-muted':False,
                      'media.preload.default':0,'media.preload.auto':0}) as d:
    d.chrome("""window.mediaGuard=ch=>{
      ch.QueryInterface(Components.interfaces.nsIHttpChannel);
      if(ch.loadInfo.externalContentPolicyType===Components.interfaces.nsIContentPolicy.TYPE_MEDIA||
        ch.URI.asciiHost.endsWith('.googlevideo.com')||ch.URI.filePath?.includes('videoplayback'))
        ch.cancel(Components.results.NS_BINDING_ABORTED);
    };Services.obs.addObserver(window.mediaGuard,'http-on-modify-request')""")
    shield(d,"s.configure(arguments[0],1,77);s.clear()",host)
    d.chrome("window.openTrustedLinkIn(arguments[0],'current')",'https://'+host+'/watch?v='+video)
    initial=None
    for target in (video,'jNQXAC9IVRw',video):
        if initial:
            d.js("""const w=window.wrappedJSObject,app=document.querySelector('ytd-app').wrappedJSObject;
              const id=arguments[0],endpoint={watchEndpoint:{videoId:id},
                commandMetadata:{webCommandMetadata:{url:'/watch?v='+id,webPageType:'WEB_PAGE_TYPE_WATCH',rootVe:3832}}};
              app.dispatchEvent(new w.CustomEvent('yt-navigate',{bubbles:true,composed:true,
                detail:w.JSON.parse(JSON.stringify({endpoint}))}));""",target)
        for _ in range(60):
            time.sleep(.35)
            state=d.js("""const player=document.getElementById('movie_player'),p=player?.wrappedJSObject?.getPlayerResponse?.();
               const id=p?.videoDetails?.videoId;
               if(!id)return {};
               return {video:id,status:p.playabilityStatus?.status,stream:!!p.streamingData,
                  breaks:!!(p.adBreakHeartbeatParams||p.adBreakParams),
                  slots:(p.adSlots?.length||0)+(p.adPlacements?.length||0)+(p.playerAds?.length||0),
                  controls:!!player.querySelector('.ytp-play-button'),paused:player.querySelector('video')?.paused,
                  captions:p.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length||0,
                  warning:!!document.querySelector('ytd-enforcement-message-view-model'),
                  initialized:document.readyState==='complete'&&!!document.querySelector('ytd-app')?.wrappedJSObject?.handleNavigate,
                  same:!arguments[0]||performance.timeOrigin===arguments[0]}""",initial)
            if state.get("video")==target and state.get("controls") and state.get("initialized"):break
        state.update(shield(d,"return {players:s.stats.all.playerResponses,errors:(s.videoErrors||0)+(s.errors||0)}"))
        print(target,state,flush=True)
        rows.append(state)
        if state.get("video")!=target:break
        if not initial:initial=d.js("return performance.timeOrigin")
        time.sleep(1)
    d.chrome("Services.obs.removeObserver(window.mediaGuard,'http-on-modify-request')")
(ROOT/'docs/bench/youtube-spa-063.json').write_text(json.dumps(rows,indent=2)+'\n')
assert [x.get('video') for x in rows]==[video,'jNQXAC9IVRw',video]
for x in rows:
    assert x['same'] and x['paused'] and x['controls'] and x['status']=='OK' and x['stream'],x
    assert not any(x[k] for k in ('breaks','slots','warning','errors')),x

"""Inspect the user's real watch page without autoplay, saving only structural counts."""
from driver import run,ROOT
from network import shield
import json,time
ID="QCB3xDd8LRo"
URL="https://www.youtube.com/watch?v="+ID
prefs={'media.autoplay.default':5,'media.autoplay.blocking_policy':2,'media.autoplay.allow-muted':False}
rows=[]
def inspect(d,mode,option=""):
    d.chrome("window.openTrustedLinkIn('about:blank','current')")
    time.sleep(.5)
    host="www.youtube.com"
    shield(d,"""s.setSite(arguments[0],arguments[1]===0?0:-1);s.configure(arguments[0],arguments[1]||1,77);s.clear()""",host,mode)
    shield(d,"""s.parseRules(arguments[0]==='exception'?'@@||www.youtube.com/watch$document':'',true);
        Services.prefs.setBoolPref('serein.statistics',arguments[0]!=='no-stats')""",option)
    d.chrome("window.openTrustedLinkIn(arguments[0],'current')",URL)
    row={}
    for _ in range(65):
        time.sleep(.4)
        row=d.js("""const info=window.wrappedJSObject?.ytInitialPlayerResponse;
           const video=document.querySelector("#movie_player video");
           if(!info)return {};
           return {videoId:info.videoDetails?.videoId,playability:info.playabilityStatus?.status,
             placements:info.adPlacements?.length||0,slots:info.adSlots?.length||0,
             kind:info.adPlacements?.[0]?.adPlacementRenderer?.config?.adPlacementConfig?.kind||null,
             heartbeat:!!info.adBreakHeartbeatParams,playerAds:info.playerAds?.length||0,
             streaming:!!info.streamingData,captionTracks:info.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length||0,
             length:info.videoDetails?.lengthSeconds,controls:!!document.querySelector(".ytp-play-button"),
             ready:video?.readyState,paused:video?.paused,warning:!!document.querySelector('ytd-enforcement-message-view-model')};""")
        if (row.get('ready') or 0)>=2 and row['controls']:break
    row.update(mode=option or ['off','standard','aggressive','custom-no-helper'][mode],
               filtered=shield(d,'return s.stats.all.playerResponses'),errors=shield(d,'return (s.errors||0)+(s.videoErrors||0)'))
    print(row,flush=True);rows.append(row)
    assert row.get('videoId')==ID and row['streaming'] and row['controls'] and row['paused'] and not row['errors']
    assert row.get("ready",0)>=2 and row["playability"]=="OK" and not row["warning"]
    if option in ("private","no-stats","exception"):
        assert row["filtered"]==0
    if mode in (1,2) and option!="exception":
        assert not any(row[k] for k in ('placements','slots','playerAds','heartbeat'))
    else:assert row['filtered']==0
def switch(d):
    # Navigate inside the existing page to a nonmusical speech clip. No clicks or autoplay.
    for _ in range(40):
        if d.js("return document.readyState==='complete' && typeof document.querySelector('ytd-app')?.wrappedJSObject?.handleNavigate==='function'"):break
        time.sleep(.25)
    time.sleep(1.5)
    origin=d.js("return performance.timeOrigin")
    d.js("""const w=window.wrappedJSObject,app=document.querySelector("ytd-app").wrappedJSObject;
      const id="jNQXAC9IVRw";
      const endpoint=w.JSON.parse(JSON.stringify({watchEndpoint:{videoId:id},
        commandMetadata:{webCommandMetadata:{url:"/watch?v="+id,webPageType:"WEB_PAGE_TYPE_WATCH",rootVe:3832}}}));
      app.dispatchEvent(new w.CustomEvent("yt-navigate", {bubbles:true,composed:true,
        detail:w.JSON.parse(JSON.stringify({endpoint}))}));""")
    for _ in range(75):
        time.sleep(.4)
        row=d.js("""const p=document.querySelector("#movie_player")?.wrappedJSObject?.getPlayerResponse?.();
          const v=document.querySelector("#movie_player video");
          return {videoId:p?.videoDetails?.videoId, sameDocument:arguments[0]===performance.timeOrigin,
            placements:p?.adPlacements?.length||0,slots:p?.adSlots?.length||0,heartbeat:!!p?.adBreakHeartbeatParams,
            playerAds:p?.playerAds?.length||0,streaming:!!p?.streamingData,controls:!!document.querySelector(".ytp-play-button"),
            ready:v?.readyState,paused:v?.paused,playability:p?.playabilityStatus?.status};""",origin)
        if row.get("videoId")=="jNQXAC9IVRw" and row["ready"]:break
    row.update(mode="standard-SPA",filtered=shield(d,"return s.stats.all.playerResponses")-rows[-1]["filtered"],
               errors=shield(d,"return (s.errors||0)+(s.videoErrors||0)"))
    print(row,flush=True)
    assert row.get("videoId")=="jNQXAC9IVRw" and row["streaming"] and row["sameDocument"] and row["controls"]
    assert not any(row[k] for k in ("placements","slots","playerAds","heartbeat","errors"))
    rows.append(row)

if __name__=='__main__':
    with run(extra_prefs=prefs) as d:
        for mode in [0,1,2,3,1]:inspect(d,mode)
        switch(d)
        inspect(d,1,"exception")
        inspect(d,1,"no-stats")
    with run(extra_prefs=prefs,private=True) as d:
        inspect(d,1,"private")
    (ROOT/'docs/bench/watch-fix-063.json').write_text(json.dumps(rows,indent=2))

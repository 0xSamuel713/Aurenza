"""Observe a short, non-musical public speech clip, never save media."""
from benchmark import browser,OUT,SITES
from network import shield
import json,time
with browser('serein') as d:
    shield(d,"s.configure('',2);s.setAudit(true)")
    d.go(SITES['watch'])
    time.sleep(7)
    assert d.js("return location.pathname==='/watch' && location.search.includes('jNQXAC9IVRw') && document.title.includes('Me at the zoo')")
    assert d.js("""const p=document.querySelector("#movie_player")?.wrappedJSObject?.getPlayerResponse?.();
      return p?.videoDetails?.videoId==="jNQXAC9IVRw"&&Number(p.videoDetails.lengthSeconds)<=20&&
        !p.adPlacements?.length&&!p.playerAds?.length&&!p.adSlots?.length&&!p.adBreakHeartbeatParams""")
    d.js("""document.addEventListener("playing",e=>{
      if(!location.search.includes("jNQXAC9IVRw")||e.target.duration>21||document.querySelector("#movie_player.ad-showing"))e.target.pause()
    },true)""")
    result=d.js("""const v=document.querySelector('#movie_player video');
      if(!v || document.querySelector('#movie_player.ad-showing'))return 'not ready';
      v.muted=true;
      return v.play().then(()=>'playing',e=>e.name)""")
    if result=='NotAllowedError':
        from shields import click
        click(d,'#movie_player button.ytp-play-button')
        result='user gesture'
    print('Playback',result,flush=True)
    samples=[]
    for n in range(13):
        row=d.js("""const v=document.querySelector('#movie_player video');
          if(!v)return {missing:true};
          if(location.search.indexOf('jNQXAC9IVRw')<0){v.pause();return {navigated:true}}
          return {second:v.currentTime,duration:v.duration,ready:v.readyState,ended:v.ended,
            paused:v.paused,ad:!!document.querySelector('#movie_player.ad-showing'),
            warning:!!document.querySelector('ytd-enforcement-message-view-model'),
            width:v.videoWidth,error:v.error?.code,frames:v.getVideoPlaybackQuality().totalVideoFrames}""")
        samples.append(row)
        print(row,flush=True)
        if row.get('ended') or row.get('navigated'):break
        time.sleep(2)
    totals=shield(d,'return s.stats.all')
    d.go('about:blank')
    (OUT/'playback-063.json').write_text(json.dumps(dict(start=result,samples=samples,blocked=totals),indent=2))
    assert all(not s.get('ad') and not s.get('warning') and not s.get('error') for s in samples)
    assert samples[-1].get('ended') and samples[-1]['frames']>100
